import type { ReadTx } from '@heynixie/kernel';
import type { GoogleScope, GoogleSignIns } from '../types.ts';

export type ClientUser = 'account' | 'sign-in' | 'removal';

// What still needs the client: an account, a sign-in that you may still finish, or an account that you
// forgot and that Google hasn't heard of yet. null when nothing does.
export async function readClientUser(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'nowMs' | 'wired'>,
  signIns: Pick<GoogleSignIns, 'list'>,
): Promise<ClientUser | null> {
  const account = await tx.db
    .selectFrom('google_accounts')
    .select('account_id')
    .where('event_id', 'is not', null)
    .executeTakeFirst();

  if (account !== undefined) {
    return 'account';
  }

  const open = await tx.db
    .selectFrom('google_sign_ins')
    .select('sign_in')
    .where('expires_at_ms', '>', tx.nowMs)
    .executeTakeFirst();

  if (open !== undefined) {
    return 'sign-in';
  }

  const list = await signIns.list(tx);

  return list.removed.some((removed) => removed.outcome === 'pending') ? 'removal' : null;
}
