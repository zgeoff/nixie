import type { ActionID, ReadTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import type { ComputerScope } from '../types.ts';

// Past these, the assistant opens a page again.
const MOST = 20;

// The newest actions that opened the desktop by their own right, the newest first. Forgetting what an
// action answered takes its right away too, so whoever opens the desktop goes on to the next.
export async function readOpenings(tx: ReadTx<ComputerScope>): Promise<readonly ActionID[]> {
  const rows = await tx.db
    .selectFrom('computer_openings')
    .select('action_id')
    .orderBy('seq', 'desc')
    .limit(MOST)
    .execute();

  return rows.map((row) => toTagged<ActionID>(row.action_id));
}
