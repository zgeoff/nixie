import type { DefaultSignIn, SignIn } from './attach-use.ts';

export function toDefaultSignIn(own: SignIn): DefaultSignIn {
  const { clientSecret, ...signIn } = own;

  return clientSecret === undefined
    ? signIn
    : {
        ...signIn,
        clientSecret: { read: () => Promise.resolve({ kind: 'present', value: clientSecret }) },
      };
}
