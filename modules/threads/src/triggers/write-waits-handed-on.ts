import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { readThreadRow } from '../state/read-thread-row.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';
import { readWaitMatch } from './read-wait-match.ts';
import type { TriggerDeps } from './types.ts';
import { writeImportedWait } from './write-imported-wait.ts';

export interface WaitHeir {
  readonly inboxID: string;

  // The triggers whose waits the heir takes on, as <feature>.<name>.
  readonly triggers: readonly string[];
}

// Moves an inbox's waits for the named triggers to the heir's inbox. The feature that offers the
// trigger hears of each as if it were set now, so its timers serve the heir's subjects.
export async function writeWaitsHandedOn(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  inboxID: string,
  heir: WaitHeir,
): Promise<void> {
  const thread = await readThreadRow(tx, heir.inboxID);

  invariant(thread !== null, 'the heir has an inbox');

  const rows = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('thread_id', '=', inboxID)
    .where('trigger_name', 'in', heir.triggers)
    .where('is_forgotten', '=', 0)
    .orderBy('wait_id')
    .execute();

  for (const row of rows) {
    const match = await readWaitMatch(tx, row);

    if (match === undefined) {
      continue;
    }

    await writeImportedWait(tx, {
      waitID: row.wait_id,
      inboxID: heir.inboxID,
      ...(typeof row.imported_brief_id === 'string' ? { briefID: row.imported_brief_id } : {}),
    });

    const offering = deps.getKnown().offers.get(row.trigger_name)?.offering;
    const onWaitSet = offering?.options.onWaitSet;

    if (offering !== undefined && onWaitSet !== undefined) {
      await offering.getBinding().runPort(tx.wired, (own) =>
        onWaitSet(own, {
          waitID: row.wait_id,
          on: row.trigger_name,
          match,
          subjects: SUBJECT_LIST.parse(JSON.parse(thread.cause)),
        }),
      );
    }
  }
}
