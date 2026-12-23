import type { ClientSource, GrantSite } from '../use/types.ts';
import type { KeptSignIn } from './attach-use.ts';

// What a request to the provider needs of a kept sign-in.
export function toDefaultSignIn(
  own: KeptSignIn,
  client: ClientSource | null,
): Omit<GrantSite, 'openNetwork'> {
  const { clientSecret, clientRef: _ref, within: _within, account: _account, ...signIn } = own;

  if (client !== null) {
    return { ...signIn, clientSecret: client };
  }

  return clientSecret === undefined
    ? signIn
    : {
        ...signIn,
        clientSecret: { read: () => Promise.resolve({ kind: 'present', value: clientSecret }) },
      };
}
