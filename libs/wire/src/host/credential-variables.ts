export type AuthHeader = 'bearer' | 'x-api-key';

export const credentialVariables = {
  bearer: 'ANTHROPIC_AUTH_TOKEN',
  'x-api-key': 'ANTHROPIC_API_KEY',
} as const satisfies Record<AuthHeader, string>;
