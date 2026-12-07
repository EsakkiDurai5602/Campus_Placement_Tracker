export const mobileConfig = {
  awsRegion: (process.env.EXPO_PUBLIC_AWS_REGION ?? '').trim(),
  apiBaseUrl: (process.env.EXPO_PUBLIC_API_BASE_URL ?? '').trim().replace(/\/+$/, ''),
  wsBaseUrl: (process.env.EXPO_PUBLIC_WS_BASE_URL ?? '').trim().replace(/\/+$/, ''),
  cognitoUserPoolId: (process.env.EXPO_PUBLIC_COGNITO_USER_POOL_ID ?? '').trim(),
  cognitoClientId: (process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID ?? '').trim()
} as const;
