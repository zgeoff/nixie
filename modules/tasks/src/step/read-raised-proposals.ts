import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import type { StartedClaim, TasksContext, TasksTables } from '../types';
import { conversationTaskID } from '../utils/conversation-task-id';

const proposalIDSchema = z.string();

// The proposals that the step raised on the task's thread, in its attempts since its last ending
// that was not a hold, since a held attempt committed no wait. The conversation reads a settlement
// in the note of its next turn, so it waits on none.
export async function readRaisedProposals(
  context: Pick<TasksContext, 'log'>,
  taskID: string,
  step: Pick<StartedClaim, 'stepKey' | 'startSequence'>,
): Promise<readonly string[]> {
  if (taskID === conversationTaskID) {
    return [];
  }

  const db = context.log.writer.db.$extendTables<TasksTables>();

  const since = await readHeldAttemptsStart(db, taskID, step);

  const rows = await db
    .selectFrom('records')
    .select(sql`json_extract(payload, '$.proposalID')`.as('proposalID'))
    .where('thread', '=', taskID)
    .where('kind', '=', 'proposals.proposed')
    .where('sequence', '>', since)
    .orderBy('sequence')
    .execute();

  return rows.map((row) => proposalIDSchema.parse(row.proposalID));
}

// the start of the step's first attempt after its last ending that was not a hold
async function readHeldAttemptsStart(
  db: Kysely<TasksTables>,
  taskID: string,
  step: Pick<StartedClaim, 'stepKey' | 'startSequence'>,
): Promise<number> {
  const ended = await db
    .selectFrom('records')
    .select('sequence')
    .where('thread', '=', taskID)
    .where('kind', 'in', ['task.step_errored', 'task.step_interrupted'])
    .where(sql`json_extract(payload, '$.stepKey')`, '=', step.stepKey)
    .where(sql`coalesce(json_extract(payload, '$.isHeld'), 0)`, '=', 0)
    .orderBy('sequence', 'desc')
    .limit(1)
    .executeTakeFirst();

  const first = await db
    .selectFrom('records')
    .select('sequence')
    .where('thread', '=', taskID)
    .where('kind', '=', 'task.step_started')
    .where(sql`json_extract(payload, '$.stepKey')`, '=', step.stepKey)
    .where('sequence', '>', ended?.sequence ?? 0)
    .orderBy('sequence')
    .limit(1)
    .executeTakeFirst();

  return Math.min(first?.sequence ?? step.startSequence, step.startSequence);
}
