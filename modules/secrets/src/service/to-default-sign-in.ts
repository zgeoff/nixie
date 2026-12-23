import type { SecretSource } from '../types.ts';
import type { GrantSite } from '../use/types.ts';
import type { KeptSignIn } from './attach-use.ts';

// The client's secret that a sign-in names, as it is now.
export interface ClientSecret {
  readonly source: SecretSource;

  // The token sites that may read it.
  readonly origins: readonly string[];
}

// What a request to the provider needs of a kept sign-in.
export function toDefaultSignIn(
  own: KeptSignIn,
  client: ClientSecret | null,
): Omit<GrantSite, 'openNetwork'> {
  const { clientSecret, clientRef: _ref, within: _within, account: _account, ...signIn } = own;

  if (client !== null) {
    return { ...signIn, clientSecret: client.source, clientOrigins: client.origins };
  }

  return clientSecret === undefined
    ? signIn
    : {
        ...signIn,
        clientSecret: { read: () => Promise.resolve({ kind: 'present', value: clientSecret }) },
      };
}
