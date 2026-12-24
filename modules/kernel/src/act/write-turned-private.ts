import type { SubjectRef } from '../core-tier/types.ts';
import type { DrawnCard, InstalledOperation, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { writeDescribed } from './write-described.ts';

export interface TakenCard {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;

  // The card as the approval took it, or null when nothing was drawn.
  readonly card: DrawnCard | null;
  readonly uses: readonly SubjectRef[];
}

// Keeps the words of an approved card again when a line of it turned private while it waited, so
// what the action records from here on, such as why it failed, counts as private too.
export async function writeTurnedPrivate(ktx: KernelWriteTx, taken: TakenCard): Promise<void> {
  const card = taken.card;

  if (
    card?.description.kind !== 'drawn' ||
    !card.description.value.fields.some((line) => line.isPrivate === true)
  ) {
    return;
  }

  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select('has_private_line')
    .where('action_id', '=', taken.actionID)
    .executeTakeFirstOrThrow();

  if (row.has_private_line === 1) {
    return;
  }

  await writeDescribed(ktx, {
    actionID: taken.actionID,
    installed: taken.installed,
    description: card.description,
    reads: card.reads,
    isPrivate: taken.installed.operation.isPrivate !== undefined,
    changesData: false,
    touched: taken.uses,
  });
}
