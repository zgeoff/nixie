import type { ReadTx } from '@heynixie/kernel';
import type { BackupsScope, NumberedSet } from '../types.ts';
import { toNumberedSet } from './to-numbered-set.ts';

// The sets with one of these numbers, and every set that waits for the job, by number.
export async function readRecordedSets(
  tx: Pick<ReadTx<BackupsScope>, 'db'>,
  numbers: readonly number[],
): Promise<readonly NumberedSet[]> {
  const rows = await tx.db
    .selectFrom('backups_sets')
    .selectAll()
    .where((eb) => eb.or([eb('set_number', 'in', numbers), eb('state', '=', 'staged')]))
    .orderBy('set_number')
    .execute();

  return rows.map((row) => toNumberedSet(row)).filter((set) => set !== null);
}
