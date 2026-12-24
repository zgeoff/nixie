import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import type { ConnectedServer, Keys, MCPScope, ServerAddress, SignIns } from '../types.ts';
import { buildSites } from './build-sites.ts';
import type { ConnectInput } from './connect-input.ts';

export interface AccessParts {
  readonly keys: Pick<Keys, 'put' | 'remove'>;
  readonly signIns: Pick<SignIns, 'remove'>;
}

interface AskedAccess {
  readonly address: ServerAddress;
  readonly before: ConnectedServer | null;
}

type StoredAccess =
  | { readonly kind: 'key'; readonly keyRef: string }
  | {
      readonly kind: 'sign-in';
      readonly clientID: string;
      readonly scopes: string[];
      readonly keepsSignIn: boolean;
    };

// Keeps the key or the way to sign in that a connect or a change gives, and takes away what it no
// longer needs. before is the server that a change found.
export async function writeAccess(
  tx: ApplyTx<MCPScope, NoIntent>,
  parts: AccessParts,
  input: ConnectInput,
  asked: AskedAccess,
): Promise<StoredAccess> {
  const old = asked.before?.access ?? null;

  if (input.signIn !== undefined) {
    const keepsSignIn = isSignInKept(asked.before, asked.address, input.signIn);

    if (old?.kind === 'key') {
      await parts.keys.remove(tx, old.keyRef);
    }

    if (old?.kind === 'sign-in' && old.tokenRef !== null && !keepsSignIn) {
      await parts.signIns.remove(tx, old.tokenRef);
    }

    return {
      kind: 'sign-in',
      clientID: input.signIn.clientID,
      scopes: [...input.signIn.scopes],
      keepsSignIn,
    };
  }

  if (old?.kind === 'sign-in' && old.tokenRef !== null) {
    await parts.signIns.remove(tx, old.tokenRef);
  }

  const keyRef = old?.kind === 'key' ? old.keyRef : null;

  if (input.key === undefined) {
    // The check let a change without a key through only for a server that has one.
    if (keyRef === null) {
      throw new Error('a change without a key found a server that has none');
    }

    return { kind: 'key', keyRef };
  }

  const kept = await parts.keys.put(tx, {
    ...(keyRef === null ? { label: `the key of ${input.server}` } : { ref: keyRef }),
    value: input.key,
    sites: buildSites(asked.address),
  });

  return { kind: 'key', keyRef: kept.ref };
}

// A token stays only while it goes to the same place, for the same client, and grants no more than
// asked for now.
function isSignInKept(
  before: ConnectedServer | null,
  address: ServerAddress,
  signIn: NonNullable<ConnectInput['signIn']>,
): boolean {
  const old = before?.access;

  return (
    old?.kind === 'sign-in' &&
    before?.address.url === address.url &&
    before.address.within === address.within &&
    old.clientID === signIn.clientID &&
    old.scopes.every((scope) => signIn.scopes.includes(scope))
  );
}
