import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { TasksTables } from '../../types';
import { isSettlementWaking } from './is-settlement-waking';
import { toSettledWaitState } from './to-settled-wait-state';

const settledPayloadSchema = z.object({
  family: z.string(),
  outcome: z.enum(['approved', 'declined', 'lapsed', 'withdrawn']),
  byProposer: z.boolean().default(false),
});

export interface OpeningWait {
  readonly taskID: string;
  readonly proposalID: string;

  // only the records before this sequence count; without it, every record does
  readonly beforeSequence?: number;
}

export interface OpeningWaitState {
  readonly state: 'open' | 'answered' | 'released';

  // true when the record that closed the wait first wakes its task
  readonly wakes: boolean;

  // the record that closed the wait, or null for an open wait
  readonly closedSequence: number | null;
}

// The state that a wait on a proposal takes when it opens: released when its task already left the
// proposal, answered or released as its settlement says when that came first, and open otherwise.
export async function readOpeningWaitState(
  db: Kysely<unknown>,
  wait: OpeningWait,
): Promise<OpeningWaitState> {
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
    return { state: 'released', wakes: false, closedSequence: left.sequence };
  }

  const settlement = await tasks
    .selectFrom('records')
    .select(['sequence', 'thread', 'payload'])
    .where('kind', '=', 'proposals.settled')
    .where('sequence', '<', beforeSequence)
    .where(sql`json_extract(payload, '$.proposalID')`, '=', wait.proposalID)
    .orderBy('sequence', 'desc')
    .limit(1)
    .executeTakeFirst();

  if (settlement === undefined) {
    return { state: 'open', wakes: false, closedSequence: null };
  }

  const settled = settledPayloadSchema.parse(JSON.parse(settlement.payload));

  return {
    state: toSettledWaitState(settled.outcome),
    wakes: isSettlementWaking({ ...settled, thread: settlement.thread }, wait.taskID),
    closedSequence: settlement.sequence,
  };
}
