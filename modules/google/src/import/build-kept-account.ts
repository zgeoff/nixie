import type { KeptImport } from '@heynixie/secrets';
import { GOOGLE, SIGN_IN_SITES, SIGN_IN_TYPE, TOKEN_ORIGIN } from '../constants.ts';
import { toAccountAddress } from '../state/to-account-address.ts';

export interface KeptAccount {
  // Google's own ID of the account, and the address that it gave.
  readonly googleID: string;
  readonly email: string;
  readonly refreshToken: string;

  // The client that signed in to it.
  readonly clientID: string;
}

// The sign-in of an account as the secrets service keeps one, but for its client's secret.
export function buildKeptAccount(account: KeptAccount): KeptImport['kept'][number] {
  return {
    feature: 'google',
    type: SIGN_IN_TYPE,
    label: toAccountAddress(account.email),
    value: account.refreshToken,
    sites: SIGN_IN_SITES,
    signIn: {
      tokenURL: GOOGLE.tokenURL,
      authorizeURL: GOOGLE.authorizeURL,
      revokeURL: GOOGLE.revokeURL,
      origins: [TOKEN_ORIGIN],
      clientID: account.clientID,
      account: { issuer: GOOGLE.issuer, subject: account.googleID },
    },
  };
}
