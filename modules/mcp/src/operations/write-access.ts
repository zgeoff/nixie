import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import { isSameAddress } from '../address/is-same-address.ts';
import type { ConnectedServer, MCPScope, ServerAddress, SignIns } from '../types.ts';
import type { ConnectInput } from './connect-input.ts';

interface AskedAccess {
  readonly address: ServerAddress;

  // The server that a change found.
  readonly before: ConnectedServer | null;
}

interface StoredAccess {
  readonly clientID: string;
  readonly scopes: string[];
  readonly keepsSignIn: boolean;
}

// Gives the way to sign in as the log keeps it, and ends a sign-in that the change is no longer about.
export async function writeAccess(
  tx: ApplyTx<MCPScope, NoIntent>,
  signIns: Pick<SignIns, 'remove'>,
  signIn: ConnectInput['signIn'],
  asked: AskedAccess,
): Promise<StoredAccess> {
  const keepsSignIn = isSignInKept(asked, signIn);
  const tokenRef = asked.before?.access.tokenRef ?? null;

  if (tokenRef !== null && !keepsSignIn) {
    await signIns.remove(tx, tokenRef);
  }

  return { clientID: signIn.clientID, scopes: [...signIn.scopes], keepsSignIn };
}

// A token stays only while it goes to the same place, for the same client, and grants no more than
// asked for now.
function isSignInKept(asked: AskedAccess, signIn: ConnectInput['signIn']): boolean {
  const before = asked.before;

  return (
    before !== null &&
    isSameAddress(before.address, asked.address) &&
    before.access.clientID === signIn.clientID &&
    before.access.scopes.every((scope) => signIn.scopes.includes(scope))
  );
}
