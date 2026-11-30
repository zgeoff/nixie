import type { EnvelopeRecord } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { TasksTables } from '../../types';
import { isSettlementWaking } from './is-settlement-waking';

const settledSchema = z.object({
  proposalID: z.string(),
  family: z.string(),
  outcome: z.enum(['approved', 'declined', 'lapsed', 'withdrawn']),
  byProposer: z.boolean().default(false),
});

export interface SettlementWait {
  readonly waitID: string;
  readonly taskID: string;

  // true when the settlement wakes the wait's task
  readonly wakes: boolean;
}

// The open waits that a settlement closes. The tasks projection folds the settlement before the
// waits projection closes them, so both read the same rows.
export async function readSettlementWaits(
  db: Kysely<unknown>,
  record: Pick<EnvelopeRecord, 'payload' | 'thread'>,
): Promise<readonly SettlementWait[]> {
  const settled = settledSchema.parse(record.payload);

  const open = await db
    .$extendTables<TasksTables>()
    .selectFrom('task_waits')
    .select(['wait_id', 'task_id'])
    .where('proposal_id', '=', settled.proposalID)
    .where('wait_state', '=', 'open')
    .execute();

  return open.map((wait) => ({
    waitID: wait.wait_id,
    taskID: wait.task_id,
    wakes: isSettlementWaking({ ...settled, thread: record.thread }, wait.task_id),
  }));
}
