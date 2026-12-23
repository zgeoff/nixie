import type { WriteTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from './events-owner.ts';

export async function writeLastForgetSeq(tx: WriteTransaction, seq: number): Promise<void> {
  await EVENTS_OWNER.toTables(tx)
    .insertInto('events_last_forget')
    .values({ id: 1, seq })
    .onConflict((conflict) => conflict.column('id').doUpdateSet({ seq }))
    .execute();
}
