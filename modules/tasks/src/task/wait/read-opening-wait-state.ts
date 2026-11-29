import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { TasksTables } from '../../types';
import { toSettledWaitState } from './to-settled-wait-state';

const settledPayloadSchema = z.object({
  outcome: z.enum(['approved', 'declined', 'lapsed', 'withdrawn']),
});

export interface OpeningWait {
  readonly taskID: string;
  readonly proposalID: string;

  // only the records before this sequence count; without it, every record does
  readonly beforeSequence?: number;
}

// The state that a wait on a proposal takes when it opens: released when its task already left the
// proposal, answered or released as its settlement says when that came first, and open otherwise.
export async function readOpeningWaitState(
  db: Kysely<unknown>,
  wait: OpeningWait,
): Promise<'open' | 'answered' | 'released'> {
  const tasks = db.$extendTables<TasksTables>();
  const beforeSequence = wait.beforeSequence ?? Number.MAX_SAFE_INTEGER;

  const left = await tasks
    .selectFrom('records')
    .select('sequence')
    .where('kind', '=', 'proposals.proposer_left')
    .where('thread', '=', wait.taskID)
    .where('sequence', '<', beforeSequence)
    .where(sql`json_extract(payload, '$.proposalID')`, '=', wait.proposalID)
    .limit(1)
    .executeTakeFirst();

  if (left !== undefined) {
    return 'released';
  }

  const settlement = await tasks
    .selectFrom('records')
    .select('payload')
    .where('kind', '=', 'proposals.settled')
    .where('sequence', '<', beforeSequence)
    .where(sql`json_extract(payload, '$.proposalID')`, '=', wait.proposalID)
    .orderBy('sequence', 'desc')
    .limit(1)
    .executeTakeFirst();

  if (settlement === undefined) {
    return 'open';
  }

  return toSettledWaitState(settledPayloadSchema.parse(JSON.parse(settlement.payload)).outcome);
}
