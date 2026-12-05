import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

let cachedDocClient: DynamoDBDocumentClient | null = null;

export function getDynamoDocClient(region: string): DynamoDBDocumentClient {
  if (cachedDocClient) {
    return cachedDocClient;
  }
  const client = new DynamoDBClient({ region });
  cachedDocClient = DynamoDBDocumentClient.from(client, {
    marshallOptions: {
      removeUndefinedValues: true,
      convertEmptyValues: false
    }
  });
  return cachedDocClient;
}
