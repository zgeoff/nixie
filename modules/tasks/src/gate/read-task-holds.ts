import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import type { TaskHolds } from '../types';
import { buildHoldChecks } from './build-hold-checks';

// The holds on a task, from one query, so they agree with each other. A task with no row has no
// task hold: only nixie's pause and the holds that features add reach it.
export async function readTaskHolds(db: Kysely<unknown>, taskID: string): Promise<TaskHolds> {
  const checks = buildHoldChecks(sql`${taskID}`);

  const row = await db
    .selectNoFrom([...checks].map(([reason, check]) => check.as(reason)))
    .executeTakeFirstOrThrow();

  const values: Record<string, unknown> = row;
  const holds: Record<string, boolean> = {};

  for (const reason of checks.keys()) {
    holds[reason] = Boolean(values[reason]);
  }

  return {
    ...holds,
    ended: Boolean(holds['ended']),
    nixie: Boolean(holds['nixie']),
    limit: Boolean(holds['limit']),
    task: Boolean(holds['task']),
  };
}
