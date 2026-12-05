import {
  GetSecretValueCommand,
  SecretsManagerClient
} from '@aws-sdk/client-secrets-manager';
import { z } from 'zod';
import { AppError } from '../shared/errors.js';

const razorpaySecretSchema = z.object({
  keyId: z.string().startsWith('rzp_test_', 'Only Razorpay test-mode keys (rzp_test_*) are allowed.'),
  keySecret: z.string().min(8),
  webhookSecret: z.string().min(8).default('whsec_test_placeholder')
});

export type RazorpayCredentials = z.infer<typeof razorpaySecretSchema>;

let cachedSecrets: RazorpayCredentials | null = null;

export async function loadRazorpayTestCredentials(
  region: string,
  secretArn: string,
  clientOverride?: SecretsManagerClient
): Promise<RazorpayCredentials> {
  if (cachedSecrets) {
    return cachedSecrets;
  }
  if (!secretArn) {
    throw new AppError(
      'PAYMENT_NOT_CONFIGURED',
      'Razorpay test-mode credentials ARN is not configured in this environment.',
      503
    );
  }
  const client = clientOverride ?? new SecretsManagerClient({ region });
  const res = await client.send(new GetSecretValueCommand({ SecretId: secretArn }));
  if (!res.SecretString) {
    throw new AppError('PAYMENT_NOT_CONFIGURED', 'Payment secret payload is empty.', 503);
  }
  const parsed = razorpaySecretSchema.parse(JSON.parse(res.SecretString));
  cachedSecrets = parsed;
  return parsed;
}
