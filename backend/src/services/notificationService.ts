import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import type { NotificationRepository } from '../repositories/notificationRepository.js';
import type { NotificationItem } from '../types/domain.js';

export class NotificationService {
  constructor(
    private readonly notificationRepo: Pick<NotificationRepository, 'createNotification'>,
    private readonly sesClient: Pick<SESClient, 'send'> | null,
    private readonly senderEmail: string
  ) {}

  /**
   * Persists an in-app notification and attempts decoupled SES email delivery
   * so SES sandbox/delivery failures never roll back the primary business mutation.
   */
  async notifyUser(input: {
    userId: string;
    email?: string;
    type: string;
    title: string;
    message: string;
    entityType: string;
    entityId: string;
    sendEmail?: boolean;
  }): Promise<{ notification: NotificationItem; emailSent: boolean }> {
    const notification = await this.notificationRepo.createNotification({
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      entityType: input.entityType,
      entityId: input.entityId
    });

    if (!input.sendEmail || !input.email || !this.sesClient) {
      return { notification, emailSent: false };
    }

    try {
      await this.sesClient.send(
        new SendEmailCommand({
          Source: this.senderEmail,
          Destination: { ToAddresses: [input.email] },
          Message: {
            Subject: { Data: `[PlaceTrack] ${input.title}` },
            Body: {
              Text: { Data: input.message }
            }
          }
        })
      );
      return { notification, emailSent: true };
    } catch {
      return { notification, emailSent: false };
    }
  }
}
