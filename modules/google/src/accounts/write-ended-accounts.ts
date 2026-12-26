import type { ReadTx, WorkerContext } from '@heynixie/kernel';
import { readAccount } from '../state/read-account.ts';
import type { GoogleScope } from '../types.ts';
import type { BreakParts } from './types.ts';
import { writeBrokenAccount } from './write-broken-account.ts';

// Notes each account whose sign-in passed its end, and tells of it once. It finds one that ended while
// nixie was down too.
export async function writeEndedAccounts(
  context: Pick<WorkerContext<GoogleScope>, 'read' | 'write'>,
  parts: BreakParts,
): Promise<void> {
  const found = await context.read((tx) => readUnnoted(tx));

  if (found.length === 0) {
    return;
  }

  await context.write(async (tx) => {
    for (const row of await readUnnoted(tx)) {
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
  });
}

function readUnnoted(tx: Pick<ReadTx<GoogleScope>, 'db' | 'nowMs'>) {
  return tx.db
    .selectFrom('google_accounts')
    .select(['account_id', 'broken_since_ms'])
    .where('event_id', 'is not', null)
    .where('state', '!=', 'ended')
    .where('ends_at_ms', '<=', tx.nowMs)
    .execute();
}
