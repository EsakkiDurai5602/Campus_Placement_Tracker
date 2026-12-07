import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { cleanupSyntheticData, seedSyntheticData } from './seedSyntheticData.js';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

async function main() {
  const mode = process.argv.includes('--cleanup') ? 'cleanup' : 'seed';
  const region = getArg('--region') ?? process.env.AWS_REGION;
  const tableName = getArg('--table') ?? process.env.DYNAMODB_TABLE_NAME;
  const environment = getArg('--env') ?? process.env.APP_ENV ?? 'dev';
  const confirm = process.argv.includes('--confirm');

  if (!region) {
    throw new Error('Pass --region <AwsRegion> (or set AWS_REGION in .env).');
  }
  if (!tableName) {
    throw new Error('Pass --table <DynamoDBTableName> (or set DYNAMODB_TABLE_NAME).');
  }

  const docClient = getDynamoDocClient(region);
  if (mode === 'cleanup') {
    const res = await cleanupSyntheticData({ docClient, tableName, environment, confirm });
    console.log(JSON.stringify({ mode, environment, tableName, ...res }));
  } else {
    const res = await seedSyntheticData({ docClient, tableName, environment, confirm });
    console.log(JSON.stringify({ mode, environment, tableName, ...res }));
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
