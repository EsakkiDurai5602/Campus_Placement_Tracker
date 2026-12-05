import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand
} from '@aws-sdk/client-apigatewaymanagementapi';
import type { WsConnectionRepository } from '../repositories/wsConnectionRepository.js';

export class RealtimeService {
  constructor(
    private readonly wsRepo: Pick<
      WsConnectionRepository,
      'listConnectionsForUser' | 'deleteConnection'
    >,
    private readonly apiGwClient: Pick<ApiGatewayManagementApiClient, 'send'> | null
  ) {}

  /**
   * Pushes real-time status events only to authorized target user connections,
   * automatically cleaning up stale connections on GoneException (410).
   */
  async publishToUsers(userIds: string[], payload: Record<string, unknown>): Promise<void> {
    if (!this.apiGwClient) {
      return;
    }

    const uniqueUserIds = Array.from(new Set(userIds));
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8');

    for (const userId of uniqueUserIds) {
      const conns = await this.wsRepo.listConnectionsForUser(userId);
      await Promise.all(
        conns.map(async (conn) => {
          try {
            await this.apiGwClient!.send(
              new PostToConnectionCommand({
                ConnectionId: conn.connectionId,
                Data: encoded
              })
            );
          } catch (err) {
            const name = (err as { name?: string } | undefined)?.name;
            const status = (err as { $metadata?: { httpStatusCode?: number } } | undefined)
              ?.$metadata?.httpStatusCode;
            if (name === 'GoneException' || status === 410) {
              await this.wsRepo.deleteConnection(conn.connectionId);
            }
          }
        })
      );
    }
  }
}
