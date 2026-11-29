import { sql } from 'kysely';
import { z } from 'zod';
import type { TasksContext, TasksTables } from '../types';
import { conversationTaskID } from '../utils/conversation-task-id';

const proposalIDSchema = z.string();

// The proposals that the task raised while the step ran and whose settlement wakes it, each of
// which the proposals module committed in a transaction of its own, on the task's thread. An
// action's outcome and the conversation's next-turn note stand in for a settlement.
export async function readRaisedProposals(
  context: Pick<TasksContext, 'log'>,
  taskID: string,
  startSequence: number,
): Promise<readonly string[]> {
  if (taskID === conversationTaskID) {
    return [];
  }

  const rows = await context.log.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('records')
    .select(sql`json_extract(payload, '$.proposalID')`.as('proposalID'))
    .where('thread', '=', taskID)
    .where('kind', '=', 'proposals.proposed')
    .where(sql`json_extract(payload, '$.family')`, '!=', 'action')
    .where('sequence', '>', startSequence)
    .orderBy('sequence')
    .execute();

  return rows.map((row) => proposalIDSchema.parse(row.proposalID));
}
