export const mobileConfig = {
  awsRegion: process.env.EXPO_PUBLIC_AWS_REGION ?? 'ap-south-1',
  apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://10.0.2.2:3001/api/v1',
  wsBaseUrl: process.env.EXPO_PUBLIC_WS_BASE_URL ?? '',
  cognitoUserPoolId: process.env.EXPO_PUBLIC_COGNITO_USER_POOL_ID ?? '',
  cognitoClientId: process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID ?? ''
} as const;
