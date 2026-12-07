/**
 * Normalizes a public URL env variable by trimming whitespace and trailing slashes.
 */
export function normalizePublicUrl(raw: string | undefined, fallback: string): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  return trimmed.length > 0 ? trimmed : fallback;
}

export const publicConfig = {
  awsRegion: (process.env.NEXT_PUBLIC_AWS_REGION ?? '').trim(),
  apiBaseUrl: normalizePublicUrl(process.env.NEXT_PUBLIC_API_BASE_URL, ''),
  wsBaseUrl: normalizePublicUrl(process.env.NEXT_PUBLIC_WS_BASE_URL, ''),
  cognitoUserPoolId: (process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID ?? '').trim(),
  cognitoClientId: (process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? '').trim()
} as const;
