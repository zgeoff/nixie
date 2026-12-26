import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { readAccount } from '../state/read-account.ts';
import type { GoogleScope } from '../types.ts';
import type { BreakParts } from './types.ts';
import { writeBrokenAccount } from './write-broken-account.ts';

// Notes each account whose sign-in passed its end, and tells of it once. It finds one that ended while
// nixie was down too.
export async function writeEndedAccounts(
  tx: WriteTx<GoogleScope>,
  parts: BreakParts,
): Promise<void> {
  for (const row of await readUnnotedEnds(tx)) {
    const account = await readAccount(tx, row.account_id);

    if (account === null || account.endsAtMs === null) {
      continue;
    }

    await writeBrokenAccount(
      tx,

      // The break as it was noted, so an end that breaks a working account starts its own.
      { ...account, brokenSinceMs: row.broken_since_ms },
      { now: 'ended', why: null, sinceMs: account.endsAtMs },
      parts,
    );
  }
}

// The accounts whose sign-in passed its end, and whose end nothing noted yet.
export function readUnnotedEnds(tx: Pick<ReadTx<GoogleScope>, 'db' | 'nowMs'>) {
  return tx.db
    .selectFrom('google_accounts')
    .select(['account_id', 'broken_since_ms'])
    .where('event_id', 'is not', null)
    .where('state', '!=', 'ended')
    .where('ends_at_ms', '<=', tx.nowMs)
    .execute();
}
