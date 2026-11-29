import type { EnvelopeRecord, Projection } from '@heynixie/log';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import type { TasksTables } from '../../types';
import { taskWaitOpenedCodec } from '../codec/task-wait-opened-codec';
import { parseTaskRecord } from '../record/parse-task-record';
import { isSettlementWaking } from './is-settlement-waking';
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
  fold: (tx, record) => {
    if (record.kind === 'task.wait_opened') {
      return openWait(tx, record);
    }

    if (record.kind === 'proposals.settled') {
      const settled = settledSchema.parse(record.payload);

      return closeOpenWaits(tx, {
        match: { proposalID: settled.proposalID },
        to: toSettledWaitState(settled.outcome),
        wokeSequence: isSettlementWaking(settled) ? record.sequence : null,
      });
    }

    if (record.kind === 'proposals.proposer_left' && record.thread !== null) {
      return closeOpenWaits(tx, {
        match: { proposalID: leftSchema.parse(record.payload).proposalID, taskID: record.thread },
        to: 'released',
        wokeSequence: record.sequence,
      });
    }

    const parsed = parseTaskRecord(record);

    const isEnd =
      parsed?.kind === 'task.stopped' ||
      parsed?.kind === 'task.closed' ||
      (parsed?.kind === 'task.step_committed' && parsed.nextState === 'done') ||
      (parsed?.kind === 'task.step_errored' && parsed.nextState === 'failed');

    if (!isEnd) {
      return Promise.resolve([]);
    }

    return closeOpenWaits(tx, {
      match: { taskID: parsed.taskID },
      to: 'released',
      wokeSequence: null,
    });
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

  const opening = await readOpeningWaitState(tx, {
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
      wait_state: opening.state,
      opened_sequence: record.sequence,
      woke_sequence: opening.state !== 'open' && opening.wakes ? record.sequence : null,
    })
    .onConflict((conflict) => conflict.columns(['task_id', 'proposal_id']).doNothing())
    .returning('wait_id')
    .execute();

  return inserted.map((row) => row.wait_id);
}

interface WaitClose {
  readonly match: { readonly proposalID?: string; readonly taskID?: string };
  readonly to: 'answered' | 'released';

  // the closing record when the close wakes the task, else null
  readonly wokeSequence: number | null;
}

// A waiting task wakes on an answer, and on a release only when it waits on nothing else.
async function closeOpenWaits(
  tx: Transaction<unknown>,
  close: WaitClose,
): Promise<readonly string[]> {
  const db = tx.$extendTables<TasksTables>();

  let query = db
    .updateTable('task_waits')
    .set({ wait_state: close.to, woke_sequence: close.wokeSequence })
    .where('wait_state', '=', 'open');

  if (close.match.proposalID !== undefined) {
    query = query.where('proposal_id', '=', close.match.proposalID);
  }

  if (close.match.taskID !== undefined) {
    query = query.where('task_id', '=', close.match.taskID);
  }

  const moved = await query.returning(['wait_id', 'task_id']).execute();

  if (close.wokeSequence !== null) {
    for (const taskID of new Set(moved.map((row) => row.task_id))) {
      const hasOpenWait = await probeOpenWait(tx, taskID);

      if (close.to === 'answered' || !hasOpenWait) {
        await db
          .updateTable('tasks')
          .set({ state: 'ready', updated_sequence: close.wokeSequence })
          .where('task_id', '=', taskID)
          .where('state', '=', 'waiting')
          .execute();
      }
    }
  }

  return moved.map((row) => row.wait_id);
}
