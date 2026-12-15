import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import type { NotificationRepository } from '../repositories/notificationRepository.js';
import { escapeHtmlText, extractEmailAddress, formatSenderAddress } from '../shared/email.js';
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
      const replyTo = extractEmailAddress(this.senderEmail);
      const safeTitle = escapeHtmlText(input.title);
      const safeMessage = escapeHtmlText(input.message);
      const htmlBody = [
        '<!doctype html>',
        '<html lang="en">',
        '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>',
        '<body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">',
        '<div style="max-width:560px;margin:24px auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">',
        '<h1 style="margin:0 0 12px;font-size:20px;color:#4338ca;">PlaceTrack</h1>',
        `<h2 style="margin:0 0 12px;font-size:17px;">${safeTitle}</h2>`,
        `<p style="font-size:15px;line-height:1.6;">${safeMessage}</p>`,
        '<p style="margin:24px 0 0;font-size:13px;color:#475569;">Regards,<br><strong>PlaceTrack Notifications</strong></p>',
        '</div>',
        '</body>',
        '</html>'
      ].join('');
      await this.sesClient.send(
        new SendEmailCommand({
          Source: formatSenderAddress(this.senderEmail, 'PlaceTrack Notifications'),
          Destination: { ToAddresses: [input.email] },
          ...(replyTo ? { ReplyToAddresses: [replyTo] } : {}),
          Message: {
            Subject: { Data: `[PlaceTrack] ${input.title}`, Charset: 'UTF-8' },
            Body: {
              Text: { Data: input.message, Charset: 'UTF-8' },
              Html: { Data: htmlBody, Charset: 'UTF-8' }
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
