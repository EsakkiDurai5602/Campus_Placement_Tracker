export const publicConfig = {
  awsRegion: process.env.NEXT_PUBLIC_AWS_REGION ?? 'ap-south-1',
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001/api/v1',
  wsBaseUrl: process.env.NEXT_PUBLIC_WS_BASE_URL ?? '',
  cognitoUserPoolId: process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID ?? '',
  cognitoClientId: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? ''
} as const;
