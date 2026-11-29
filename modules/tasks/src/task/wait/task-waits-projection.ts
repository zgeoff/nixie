import type { EnvelopeRecord, Projection } from '@heynixie/log';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import type { TasksTables } from '../../types';
import { taskWaitOpenedCodec } from '../codec/task-wait-opened-codec';
import { parseTaskRecord } from '../record/parse-task-record';
import { probeOpenWait } from './probe-open-wait';
import { readOpeningWaitState } from './read-opening-wait-state';
import { toSettledWaitState } from './to-settled-wait-state';

const settledSchema = z.object({
  proposalID: z.string(),
  family: z.string(),
  outcome: z.enum(['approved', 'declined', 'lapsed', 'withdrawn']),
});

const leftSchema = z.object({ proposalID: z.string() });

// A closing record can land on another thread or outside the inbox, so closing a wait wakes its task
// here rather than through the inbox.
export const taskWaitsProjection: Projection = {
  table: 'task_waits',
  keyColumn: 'wait_id',
  fold: async (tx, record) => {
    const db = tx.$extendTables<TasksTables>();

    if (record.kind === 'task.wait_opened') {
      return openWait(tx, record);
    }

    if (record.kind === 'proposals.settled') {
      const settled = settledSchema.parse(record.payload);
      const to = toSettledWaitState(settled.outcome);

      const moved = await moveOpenWaits(db, { proposalID: settled.proposalID }, to);

      if (shouldSettlementWake(settled)) {
        await writeWaitWakes(tx, moved, {
          sequence: record.sequence,
          onlyWhenLast: to === 'released',
        });
      }

      return moved.map((wait) => wait.waitID);
    }

    if (record.kind === 'proposals.proposer_left' && record.thread !== null) {
      const moved = await moveOpenWaits(
        db,
        {
          proposalID: leftSchema.parse(record.payload).proposalID,
          taskID: record.thread,
        },
        'released',
      );

      await writeWaitWakes(tx, moved, {
        sequence: record.sequence,
        onlyWhenLast: true,
      });

      return moved.map((wait) => wait.waitID);
    }

    const parsed = parseTaskRecord(record);

    const isEnd =
      parsed?.kind === 'task.stopped' ||
      parsed?.kind === 'task.closed' ||
      (parsed?.kind === 'task.step_committed' && parsed.nextState === 'done') ||
      (parsed?.kind === 'task.step_errored' && parsed.nextState === 'failed');

    if (!isEnd) {
      return [];
    }

    const moved = await moveOpenWaits(db, { taskID: parsed.taskID }, 'released');

    return moved.map((wait) => wait.waitID);
  },
};

// A proposal settles or loses a proposer in a transaction of its own, so either can come before the
// step that raised it commits. The wait then opens closed, where nothing would ever answer it.
async function openWait(
  tx: Transaction<unknown>,
  record: EnvelopeRecord,
): Promise<readonly string[]> {
  const db = tx.$extendTables<TasksTables>();
  const opened = taskWaitOpenedCodec.decode(record.payload);

  const waitState = await readOpeningWaitState(tx, {
    taskID: opened.taskID,
    proposalID: opened.proposalID,
    beforeSequence: record.sequence,
  });

  const inserted = await db
    .insertInto('task_waits')
    .values({
      wait_id: opened.waitID,
      task_id: opened.taskID,
      proposal_id: opened.proposalID,
      wait_state: waitState,
      opened_sequence: record.sequence,
    })
    .onConflict((conflict) => conflict.columns(['task_id', 'proposal_id']).doNothing())
    .returning('wait_id')
    .execute();

  return inserted.map((row) => row.wait_id);
}

interface WaitMatch {
  readonly proposalID?: string;
  readonly taskID?: string;
}

interface MovedWait {
  readonly waitID: string;
  readonly taskID: string;
}

async function moveOpenWaits(
  db: Transaction<TasksTables>,
  match: WaitMatch,
  to: 'answered' | 'released',
): Promise<readonly MovedWait[]> {
  let query = db.updateTable('task_waits').set({ wait_state: to }).where('wait_state', '=', 'open');

  if (match.proposalID !== undefined) {
    query = query.where('proposal_id', '=', match.proposalID);
  }

  if (match.taskID !== undefined) {
    query = query.where('task_id', '=', match.taskID);
  }

  const moved = await query.returning(['wait_id', 'task_id']).execute();

  return moved.map((row) => ({ waitID: row.wait_id, taskID: row.task_id }));
}

// An approved action's own outcome wakes the task once the action has run, so its approval wakes
// nothing, as the approval record itself does not.
function shouldSettlementWake(settled: z.infer<typeof settledSchema>): boolean {
  return settled.family !== 'action' || settled.outcome !== 'approved';
}

interface WaitWake {
  readonly sequence: number;

  // a released wait wakes its task only when the task waits on nothing else
  readonly onlyWhenLast: boolean;
}

async function writeWaitWakes(
  tx: Transaction<unknown>,
  moved: readonly MovedWait[],
  wake: WaitWake,
): Promise<void> {
  const db = tx.$extendTables<TasksTables>();
  const taskIDs = [...new Set(moved.map((wait) => wait.taskID))];

  for (const taskID of taskIDs) {
    const hasOpenWait = await probeOpenWait(tx, taskID);

    if (wake.onlyWhenLast && hasOpenWait) {
      continue;
    }

    await db
      .updateTable('tasks')
      .set({ state: 'ready', updated_sequence: wake.sequence })
      .where('task_id', '=', taskID)
      .where('state', '=', 'waiting')
      .execute();
  }
}
