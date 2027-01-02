import type { ActionID, ReadTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import type { ComputerScope } from '../types.ts';

// How many uses are read at a time.
const USES_READ = 100;

// The thread of the newest use of the desktop that names one, or null when none does. One act of the
// assistant writes both a view and an opening, and many uses name no thread. Uses past upToSeq are
// left out.
export async function readUseThread(
  db: ReadTx<ComputerScope>['db'],
  readThread: (actionID: ActionID) => Promise<string | null>,
  upToSeq: number | null = null,
): Promise<string | null> {
  const uses = db
    .selectFrom('computer_views')
    .select(['seq', 'action_id'])
    .unionAll(db.selectFrom('computer_openings').select(['seq', 'action_id']));

  const all = db.selectFrom(uses.as('uses')).selectAll().orderBy('seq', 'desc').limit(USES_READ);
  const newest = upToSeq === null ? all : all.where('seq', '<=', upToSeq);

  const tried = new Set<string>();

  let page = newest;

  for (;;) {
    const rows = await page.execute();

    for (const row of rows) {
      // A view with no action is from before views kept one, so nothing older says who used it last.
      if (row.action_id === null) {
        return null;
      }

      if (!tried.has(row.action_id)) {
        tried.add(row.action_id);

        const threadID = await readThread(toTagged<ActionID>(row.action_id));

        if (threadID !== null) {
          return threadID;
        }
      }
    }

    const last = rows.at(-1);

    if (last === undefined || rows.length < USES_READ) {
      return null;
    }

    page = newest.where('seq', '<', last.seq);
  }
}
