import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { StepResult, TasksTables } from '../types';
import { conversationTaskID } from '../utils/conversation-task-id';

const proposedSchema = z.object({ proposalID: z.string() });

// The proposals that a step result lists as waits and whose settlement wakes the task. An action's
// outcome and the conversation's next-turn note stand in for a settlement, so a wait on either
// would clear without waking the task.
export async function readWaitProposalIDs(
  db: Kysely<unknown>,
  taskID: string,
  result: Pick<StepResult, 'waits'>,
): Promise<readonly string[]> {
  const listed = [...new Set((result.waits ?? []).map((wait) => wait.proposalID))];

  if (taskID === conversationTaskID || listed.length === 0) {
    return [];
  }

  const unwoken = await db
    .$extendTables<TasksTables>()
    .selectFrom('records')
    .select(sql`json_extract(payload, '$.proposalID')`.as('proposalID'))
    .where('kind', '=', 'proposals.proposed')
    .where(sql`json_extract(payload, '$.proposalID')`, 'in', listed)
    .where((condition) =>
      condition.or([
        condition(sql`json_extract(payload, '$.family')`, '=', 'action'),
        condition('thread', '=', conversationTaskID),
      ]),
    )
    .execute();

  const skipped = new Set(unwoken.map((row) => proposedSchema.parse(row).proposalID));

  return listed.filter((proposalID) => !skipped.has(proposalID));
}
