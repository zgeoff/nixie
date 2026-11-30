import type { EnvelopeRecord, Projection } from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import type { TasksTables } from '../../types';
import { taskWaitOpenedCodec } from '../codec/task-wait-opened-codec';
import { parseTaskRecord } from '../record/parse-task-record';
import { readOpeningWaitState } from './read-opening-wait-state';
import { readSettlementWaits } from './read-settlement-waits';
import { toSettledWaitState } from './to-settled-wait-state';

const leftSchema = z.object({ proposalID: z.string() });

// The tasks projection wakes the task of a closed wait, so the log records that change on the
// tasks table. This projection keeps each wait's state and the record that woke its task.
export const taskWaitsProjection: Projection = {
  table: 'task_waits',
  keyColumn: 'wait_id',
  fold: (tx, record) => {
    if (record.kind === 'task.wait_opened') {
      return openWait(tx, record);
    }

    if (record.kind === 'proposals.settled') {
      return settleWaits(tx, record);
    }

    if (record.kind === 'proposals.proposer_left' && record.thread !== null) {
      return releaseWaits(tx, {
        proposalID: leftSchema.parse(record.payload).proposalID,
        taskID: record.thread,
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

    return releaseWaits(tx, { taskID: parsed.taskID });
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

const outcomeSchema = z.object({
  outcome: z.enum(['approved', 'declined', 'lapsed', 'withdrawn']),
});

async function settleWaits(
  tx: Transaction<unknown>,
  record: EnvelopeRecord,
): Promise<readonly string[]> {
  const db = tx.$extendTables<TasksTables>();

  const waits = await readSettlementWaits(tx, record);

  const state = toSettledWaitState(outcomeSchema.parse(record.payload).outcome);

  for (const wait of waits) {
    await db
      .updateTable('task_waits')
      .set({ wait_state: state, woke_sequence: wait.wakes ? record.sequence : null })
      .where('wait_id', '=', wait.waitID)
      .execute();
  }

  return waits.map((wait) => wait.waitID);
}

interface WaitRelease {
  readonly proposalID?: string;
  readonly taskID: string;
}

// A task that left a proposal, or ended, already knows, so its released waits wake nothing.
async function releaseWaits(
  tx: Transaction<unknown>,
  release: WaitRelease,
): Promise<readonly string[]> {
  let query = tx
    .$extendTables<TasksTables>()
    .updateTable('task_waits')
    .set({ wait_state: 'released', woke_sequence: null })
    .where('wait_state', '=', 'open')
    .where('task_id', '=', release.taskID);

  if (release.proposalID !== undefined) {
    query = query.where('proposal_id', '=', release.proposalID);
  }

  const moved = await query.returning('wait_id').execute();

  return moved.map((row) => row.wait_id);
}
