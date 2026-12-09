import type { EarlierAction } from '@heynixie/tools/definition';
import type { Kysely } from 'kysely';
import type { ActionsTables } from '../types';
import { buildCancelledCheck } from './build-cancelled-check';

export interface RepeatActionQuery {
  readonly taskID: string;
  readonly actionHashes: readonly string[];

  // the steps whose action counts whatever its status
  readonly stepKeys: readonly string[];
}

// The task's newest action with one of the hashes that came from one of the steps, or that is
// pending or unknown and not cancelled, whatever step queued it.
export async function readRepeat(
  db: Kysely<unknown>,
  query: RepeatActionQuery,
): Promise<EarlierAction | null> {
  const earlier = await db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select(['action_id', 'status'])
    .where('task_id', '=', query.taskID)
    .where('action_hash', 'in', [...query.actionHashes])
    .where((eb) => {
      const isLive = eb.not(buildCancelledCheck(eb));
      const isOpen = eb.and([eb('status', 'in', ['pending', 'unknown']), isLive]);

      return query.stepKeys.length === 0
        ? isOpen
        : eb.or([eb('step_key', 'in', [...query.stepKeys]), isOpen]);
    })
    .orderBy('queued_sequence', 'desc')
    .limit(1)
    .executeTakeFirst();

  return earlier === undefined ? null : { actionID: earlier.action_id, status: earlier.status };
}
