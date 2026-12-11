import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { seedDemoDataset } from './seedDemoData.js';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

async function main() {
  const region = getArg('--region') ?? process.env.AWS_REGION;
  const tableName = getArg('--table') ?? process.env.DYNAMODB_TABLE_NAME;
  const userPoolId = getArg('--user-pool') ?? process.env.COGNITO_USER_POOL_ID;
  const clientId = getArg('--client') ?? process.env.COGNITO_CLIENT_ID;
  const password = getArg('--password') ?? process.env.DEMO_SEED_PASSWORD;
  const tpoPassword = getArg('--tpo-password') ?? process.env.DEMO_TPO_PASSWORD;
  const confirm = process.argv.includes('--confirm');

  if (!region || !tableName || !userPoolId || !clientId) {
    throw new Error(
      'Pass --region, --table, --user-pool, and --client (or set AWS_REGION, DYNAMODB_TABLE_NAME, COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID).'
    );
  }
  if (!password) {
    throw new Error('Pass --password <Min8CharPassword> (or set DEMO_SEED_PASSWORD).');
  }

  const docClient = getDynamoDocClient(region);
  const cognito = new CognitoIdentityProviderClient({ region });

  const result = await seedDemoDataset({
    docClient,
    cognito,
    tableName,
    userPoolId,
    clientId,
    password,
    tpoPassword,
    confirm
  });

  console.log(JSON.stringify({ status: 'ok', region, tableName, ...result }, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
