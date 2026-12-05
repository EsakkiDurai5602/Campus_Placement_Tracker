import type { APIGatewayProxyStructuredResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { UserRepository } from '../repositories/userRepository.js';
import { WsConnectionRepository } from '../repositories/wsConnectionRepository.js';
import { getEnv } from '../shared/env.js';

export interface WebsocketHandlerDeps {
  wsRepo: Pick<WsConnectionRepository, 'saveConnection' | 'deleteConnection'>;
  userRepo: Pick<UserRepository, 'getUserById'>;
  jwtVerifier: JwtVerifier;
}

function extractWsToken(event: APIGatewayProxyWebsocketEventV2): string | null {
  const headers = (event as unknown as { headers?: Record<string, string | undefined> }).headers ?? {};
  const protoHeader = headers['sec-websocket-protocol'] ?? headers['Sec-WebSocket-Protocol'];
  if (protoHeader) {
    const protocols = protoHeader.split(',').map((p) => p.trim());
    const bearerProto = protocols.find((p) => p.startsWith('bearer.'));
    if (bearerProto) {
      return bearerProto.slice('bearer.'.length);
    }
  }
  const query = (event as unknown as { queryStringParameters?: Record<string, string | undefined> })
    .queryStringParameters;
  return query?.token ?? null;
}

export function createWebsocketHandler(deps: WebsocketHandlerDeps) {
  return async (
    event: APIGatewayProxyWebsocketEventV2
  ): Promise<APIGatewayProxyStructuredResultV2> => {
    const routeKey = event.requestContext.routeKey;
    const connectionId = event.requestContext.connectionId;

    if (routeKey === '$connect') {
      const token = extractWsToken(event);
      if (!token) {
        return { statusCode: 401, body: 'Unauthorized' };
      }
      try {
        const claims = await deps.jwtVerifier.verify(token);
        const user = await deps.userRepo.getUserById(claims.sub);
        if (!user || user.status !== 'ACTIVE') {
          return { statusCode: 403, body: 'Forbidden' };
        }
        await deps.wsRepo.saveConnection(connectionId, user.userId, user.role);
        const headers =
          (event as unknown as { headers?: Record<string, string | undefined> }).headers ?? {};
        const proto = headers['sec-websocket-protocol'] ?? headers['Sec-WebSocket-Protocol'];
        return {
          statusCode: 200,
          ...(proto ? { headers: { 'Sec-WebSocket-Protocol': 'placetrack' } } : {}),
          body: 'Connected'
        };
      } catch {
        return { statusCode: 401, body: 'Unauthorized' };
      }
    }

    if (routeKey === '$disconnect') {
      await deps.wsRepo.deleteConnection(connectionId);
      return { statusCode: 200, body: 'Disconnected' };
    }

    return { statusCode: 200, body: JSON.stringify({ type: 'PONG' }) };
  };
}

let defaultHandler: ReturnType<typeof createWebsocketHandler> | null = null;

export async function handler(
  event: APIGatewayProxyWebsocketEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!defaultHandler) {
    const env = getEnv();
    const docClient = getDynamoDocClient(env.AWS_REGION);
    defaultHandler = createWebsocketHandler({
      wsRepo: new WsConnectionRepository(docClient, env.DYNAMODB_TABLE_NAME),
      userRepo: new UserRepository(docClient, env.DYNAMODB_TABLE_NAME),
      jwtVerifier: createCognitoJwtVerifier({
        region: env.AWS_REGION,
        userPoolId: env.COGNITO_USER_POOL_ID,
        clientId: env.COGNITO_CLIENT_ID
      })
    });
  }
  return defaultHandler(event);
}
