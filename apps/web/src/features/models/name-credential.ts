import type { ShownProvider } from './types.ts';

// The provider's own word for what nixie keeps of an account, such as a token.
export function nameCredential(provider: Pick<ShownProvider, 'credentialName'>): string {
  return provider.credentialName ?? 'sign-in';
}
