import type { WriteTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import type { BoundProjection } from '../types.ts';
import type { LedgerEntry } from './types.ts';

// Takes each projection that an installed owner no longer has out of the ledger, because no start
// brings it back. One whose owner is not installed stays, for the start that installs the owner again.
export async function removeRetiredProjections(
  tx: WriteTransaction,
  ledger: readonly Pick<LedgerEntry, 'owner' | 'name'>[],
  installed: readonly BoundProjection[],
): Promise<void> {
  const retired = ledger.filter(
    (entry) =>
      installed.some((projection) => projection.owner === entry.owner) &&
      !installed.some(
        (projection) => projection.owner === entry.owner && projection.name === entry.name,
      ),
  );

  for (const entry of retired) {
    await EVENTS_OWNER.toTables(tx)
      .deleteFrom('events_projections')
      .where('owner', '=', entry.owner)
      .where('name', '=', entry.name)
      .execute();
  }
}
