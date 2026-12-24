import type { KeptSignIn } from '../service/attach-use.ts';
import type { PendingSignIn } from './types.ts';

// What nixie keeps of a sign-in beside its token. The subject is null until an ID token names it.
export function toKeptSignIn(pending: PendingSignIn, subject: string | null): KeptSignIn {
  const provider = pending.provider;
  const revokeURL = provider.revokeURL;
  const addresses = [provider.tokenURL, ...(revokeURL === undefined ? [] : [revokeURL])];

  return {
    tokenURL: provider.tokenURL,
    authorizeURL: provider.authorizeURL,
    ...(revokeURL === undefined ? {} : { revokeURL }),
    origins: [...new Set(addresses.map((address) => new URL(address).origin))],
    clientID: pending.clientID,
    ...(pending.clientRef === undefined ? {} : { clientRef: pending.clientRef }),
    ...(pending.resource === undefined ? {} : { resource: pending.resource }),
    ...(pending.within === undefined ? {} : { within: pending.within }),
    ...(subject === null || provider.issuer === undefined
      ? {}
      : { account: { issuer: provider.issuer, subject } }),
  };
}
