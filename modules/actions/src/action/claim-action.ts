import type { Lease } from '@heynixie/tasks/runner';
import { claimLease } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import { buildGateFilter } from '@heynixie/tasks/task';
import { sql } from 'kysely';
import type { ActionsTables } from '../types';
import { buildCancelledCheck } from './build-cancelled-check';
import { buildGateWork } from './build-gate-work';
import { buildHeldCheck } from './build-held-check';

export interface ClaimActionOptions {
  readonly holder: string;
  readonly leaseMs: number;

  // The tool name prefixes whose actions wait, read at each claim: with a person holding the
  // computer, no action of a `computer.` tool starts. A held action stays pending, with no attempt
  // and no wake.
  readonly readHeldToolPrefixes?: () => readonly string[];
}

export function claimAction(
  context: TasksContext,
  options: ClaimActionOptions,
): Promise<Lease | null> {
  return claimLease(context, {
    kind: 'action',
    holder: options.holder,
    durationMs: options.leaseMs,
    readCandidate: async (tx, now) => {
      const held = options.readHeldToolPrefixes?.() ?? [];

      const row = await tx
        .$extendTables<ActionsTables>()
        .selectFrom('actions')
        .leftJoin('leases', (join) =>
          join
            .on('leases.kind', '=', sql.lit('action'))
            .onRef('leases.work_id', '=', 'actions.action_id'),
        )
        .innerJoin('tasks', 'tasks.task_id', 'actions.task_id')
        .select([
          'actions.action_id',
          'actions.task_id',
          'actions.attempt_count',
          'actions.step_key',
        ])
        .where((eb) =>
          eb.or([
            eb.and([
              eb('actions.status', '=', 'pending'),
              eb('actions.next_attempt_at', '<=', now),
            ]),

            // an action whose outcome is unknown comes back for its read-only check
            eb.and([eb('actions.status', '=', 'unknown'), eb('actions.reconcile_at', '<=', now)]),
          ]),
        )
        .where('actions.held_by_proposal_id', 'is', null)
        .where('actions.is_tap_held', '=', 0)

        // a task's step runs an action of a tool that runs inside the turn
        .where('actions.runs_in_step', '=', 0)
        .where((eb) => eb.and(held.map((prefix) => eb('actions.tool', 'not like', `${prefix}%`))))
        .where((eb) => eb.not(buildCancelledCheck(eb)))
        .where((eb) =>
          buildGateFilter(eb, 'action', {
            taskID: sql.ref('actions.task_id'),

            // an end hook's action counts as started, as the attempt start's gate work counts it
            isStarted: sql`(actions.attempt_count > 0 or actions.step_key like 'ended:%')`,
          }),
        )
        .where((eb) => eb.not(buildHeldCheck(eb)))
        .where((eb) => eb.or([eb('leases.holder', 'is', null), eb('leases.expires_at', '<=', now)]))
        .orderBy(sql`coalesce(actions.reconcile_at, actions.next_attempt_at)`)
        .limit(1)
        .executeTakeFirst();

      return row === undefined
        ? null
        : { workID: row.action_id, taskID: row.task_id, isStarted: buildGateWork(row).isStarted };
    },
  });
}
