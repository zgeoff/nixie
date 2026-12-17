import type { Updateable } from 'kysely';
import type { WriteTransaction } from '../../core-tier/types.ts';
import type { HarnessTables } from './harness-owner.ts';
import { HARNESS_OWNER } from './harness-owner.ts';

type ActionRow = HarnessTables['test_actions'];

// The fake action area keeps its records in these rows; only these seeds write them.
export async function seedActionRow(tx: WriteTransaction, row: ActionRow): Promise<void> {
  await HARNESS_OWNER.toTables(tx).insertInto('test_actions').values(row).execute();
}

export async function seedActionChange(
  tx: WriteTransaction,
  actionID: string,
  change: Updateable<ActionRow>,
): Promise<void> {
  await HARNESS_OWNER.toTables(tx)
    .updateTable('test_actions')
    .set(change)
    .where('action_id', '=', actionID)
    .execute();
}

export async function seedActionRemoval(tx: WriteTransaction, actionID: string): Promise<void> {
  await HARNESS_OWNER.toTables(tx)
    .deleteFrom('test_actions')
    .where('action_id', '=', actionID)
    .execute();
}

export async function seedReceiverWrite(tx: WriteTransaction, actionID: string): Promise<void> {
  await HARNESS_OWNER.toTables(tx)
    .insertInto('test_receiver_writes')
    .values({ notice_action_id: actionID })
    .execute();
}
