import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { isSameAddress } from '../address/is-same-address.ts';
import type { ConnectedServer, MCPScope, ServerAddress, ServerSecrets } from '../types.ts';
import { buildSites } from './build-sites.ts';
import type { ConnectInput } from './connect-input.ts';

interface AskedAccess {
  readonly address: ServerAddress;

  // The server that a change found.
  readonly before: ConnectedServer | null;
}

type StoredAccess =
  | { readonly clientID: string; readonly scopes: string[]; readonly keepsSignIn: boolean }
  | { readonly keyRef: string };

// Gives the way to sign in as the log keeps it, and ends a sign-in that the change is no longer about.
export async function writeAccess(
  tx: ApplyTx<MCPScope, NoIntent>,
  secrets: ServerSecrets,
  input: Pick<ConnectInput, 'server' | 'signIn' | 'key'>,
  asked: AskedAccess,
): Promise<StoredAccess> {
  const signIn = input.signIn;
  const key = input.key;
  const keepsSignIn = signIn !== undefined && isSignInKept(asked, signIn);
  const tokenRef = asked.before?.access.tokenRef ?? null;

  if (tokenRef !== null && !keepsSignIn) {
    await secrets.signIns.remove(tx, tokenRef);
  }

  const beforeKey = asked.before?.access.keyRef;

  if (beforeKey !== undefined) {
    await secrets.keys.remove(tx, beforeKey);
  }

  if (key !== undefined) {
    const kept = await secrets.keys.put(tx, {
      label: `the key of ${input.server}`,
      value: key,
      sites: buildSites(asked.address),
    });

    return { keyRef: kept.ref };
  }

  invariant(signIn !== undefined, 'a server without a key has sign-in details');

  return { clientID: signIn.clientID, scopes: [...signIn.scopes], keepsSignIn };
}

// A token stays only while it goes to the same place, for the same client, and grants no more than
// asked for now.
function isSignInKept(asked: AskedAccess, signIn: NonNullable<ConnectInput['signIn']>): boolean {
  const before = asked.before;

  return (
    before !== null &&
    before.access.keyRef === undefined &&
    isSameAddress(before.address, asked.address) &&
    before.access.clientID === signIn.clientID &&
    before.access.scopes.every((scope) => signIn.scopes.includes(scope))
  );
}
