import { z } from 'zod';

const envSchema = z.object({
  APP_ENV: z.enum(['dev', 'staging', 'prod', 'test']).default('dev'),
  AWS_REGION: z.string().min(1),
  DYNAMODB_TABLE_NAME: z.string().min(1),
  COGNITO_USER_POOL_ID: z.string().min(1),
  COGNITO_CLIENT_ID: z.string().min(1),
  ALLOWED_WEB_ORIGINS: z
    .string()
    .default('')
    .transform((raw) =>
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  CURSOR_SIGNING_SALT: z.string().min(8),
  SES_SENDER_EMAIL: z.string().default(''),
  WS_API_ENDPOINT: z.string().default(''),
  DOCUMENTS_BUCKET_NAME: z.string().default(''),
  PAYMENT_SECRET_ARN: z.string().default(''),
  RAZORPAY_KEY_ID: z.string().default(''),
  RAZORPAY_KEY_SECRET: z.string().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().default('')
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

/**
 * Validates and caches required Lambda environment variables on cold start.
 */
export function getEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  if (cachedEnv && source === process.env) {
    return cachedEnv;
  }
  const parsed = envSchema.parse(source);
  if (source === process.env) {
    cachedEnv = parsed;
  }
  return parsed;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
