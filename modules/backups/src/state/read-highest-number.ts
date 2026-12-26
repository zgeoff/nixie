import type { ReadTx } from '@heynixie/kernel';
import type { BackupsScope } from '../types.ts';

// The highest number that any set was given, or 0.
export async function readHighestNumber(tx: Pick<ReadTx<BackupsScope>, 'db'>): Promise<number> {
  const row = await tx.db
    .selectFrom('backups_sets')
    .select((eb) => eb.fn.max('set_number').as('highest'))
    .executeTakeFirst();

  return row?.highest ?? 0;
}
