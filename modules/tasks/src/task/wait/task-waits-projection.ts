import type { EnvelopeRecord, Projection } from '@heynixie/log';
import { sql } from 'kysely';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import type { TasksTables } from '../../types';
import { taskWaitOpenedCodec } from '../codec/task-wait-opened-codec';
import { parseTaskRecord } from '../record/parse-task-record';

const settledSchema = z.object({
  proposalID: z.string(),
  outcome: z.enum(['approved', 'declined', 'lapsed', 'withdrawn']),
});

const leftSchema = z.object({ proposalID: z.string() });

// One row per wait that a step opened on a proposal its task raised. A settlement answers the wait,
// and a withdrawal releases it, as a stop, an end of the task and a proposer that left do.
export const taskWaitsProjection: Projection = {
  table: 'task_waits',
  keyColumn: 'wait_id',
  fold: (tx, record) => {
    const db = tx.$extendTables<TasksTables>();

    if (record.kind === 'task.wait_opened') {
      return openWait(tx, record);
    }

    if (record.kind === 'proposals.settled') {
      const settled = settledSchema.parse(record.payload);

      return moveOpenWaits(db, { proposalID: settled.proposalID }, toSettledState(settled.outcome));
    }

    if (record.kind === 'proposals.proposer_left' && record.thread !== null) {
      return moveOpenWaits(
        db,
        { proposalID: leftSchema.parse(record.payload).proposalID, taskID: record.thread },
        'released',
      );
    }

    const parsed = parseTaskRecord(record);

    const isEnd =
      parsed?.kind === 'task.stopped' ||
      parsed?.kind === 'task.closed' ||
      (parsed?.kind === 'task.step_committed' && parsed.nextState === 'done') ||
      (parsed?.kind === 'task.step_errored' && parsed.nextState === 'failed');

    return isEnd ? moveOpenWaits(db, { taskID: parsed.taskID }, 'released') : Promise.resolve([]);
  },
};

// A proposal settles in a transaction of its own, so it can settle before the step that raised it
// commits. The wait then opens already answered, where nothing would ever answer it.
async function openWait(
  tx: Transaction<unknown>,
  record: EnvelopeRecord,
): Promise<readonly string[]> {
  const db = tx.$extendTables<TasksTables>();
  const opened = taskWaitOpenedCodec.decode(record.payload);

  const inserted = await db
    .insertInto('task_waits')
    .values({
      wait_id: opened.waitID,
      task_id: opened.taskID,
      proposal_id: opened.proposalID,
      wait_state: 'open',
      opened_sequence: record.sequence,
    })
    .onConflict((conflict) => conflict.columns(['task_id', 'proposal_id']).doNothing())
    .returning('wait_id')
    .execute();

  if (inserted.length === 0) {
    return [];
  }

  const settlements = await db
    .selectFrom('records')
    .select('payload')
    .where('kind', '=', 'proposals.settled')
    .where('sequence', '<', record.sequence)
    .where(sql`json_extract(payload, '$.proposalID')`, '=', opened.proposalID)
    .orderBy('sequence', 'desc')
    .limit(1)
    .execute();

  const [settlement] = settlements;

  if (settlement !== undefined) {
    const outcome = settledSchema.parse(JSON.parse(settlement.payload)).outcome;

    await db
      .updateTable('task_waits')
      .set({ wait_state: toSettledState(outcome) })
      .where('wait_id', '=', opened.waitID)
      .execute();
  }

  return [opened.waitID];
}

function toSettledState(
  outcome: z.infer<typeof settledSchema>['outcome'],
): 'answered' | 'released' {
  return outcome === 'withdrawn' ? 'released' : 'answered';
}

interface WaitMatch {
  readonly proposalID?: string;
  readonly taskID?: string;
}

async function moveOpenWaits(
  db: Transaction<TasksTables>,
  match: WaitMatch,
  to: 'answered' | 'released',
): Promise<readonly string[]> {
  let query = db.updateTable('task_waits').set({ wait_state: to }).where('wait_state', '=', 'open');

  if (match.proposalID !== undefined) {
    query = query.where('proposal_id', '=', match.proposalID);
  }

  if (match.taskID !== undefined) {
    query = query.where('task_id', '=', match.taskID);
  }

  const moved = await query.returning('wait_id').execute();

  return moved.map((row) => row.wait_id);
}
