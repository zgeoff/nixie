import type { ActionID, ReadTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import type { ComputerScope } from '../types.ts';

// Past these, the assistant opens a page again.
const MOST = 20;

// The desktop keeps openings after action erasure. Skip erased actions before counting
// candidates. The sandbox checks each candidate's right to open the desktop.
export async function readOpenings(tx: ReadTx<ComputerScope>): Promise<readonly ActionID[]> {
  const actions: ActionID[] = [];

  const newest = tx.db
    .selectFrom('computer_openings')
    .select(['action_id', 'seq'])
    .orderBy('seq', 'desc')
    .limit(MOST);

  let page = newest;

  for (;;) {
    const rows = await page.execute();

    for (const row of rows) {
      if (!(await tx.readIsErased({ type: 'kernel.action', id: row.action_id }))) {
        actions.push(toTagged<ActionID>(row.action_id));

        if (actions.length === MOST) {
          return actions;
        }
      }
    }

    const last = rows.at(-1);

    if (last === undefined || rows.length < MOST) {
      return actions;
    }

    page = newest.where('seq', '<', last.seq);
  }
}
