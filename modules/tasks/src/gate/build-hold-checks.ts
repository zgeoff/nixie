import type { Expression, RawBuilder } from 'kysely';
import { sql } from 'kysely';
import type { CoreHoldReason, TaskHoldReason } from '../types';
import { holdSources } from './hold-sources';

const endedStates = ['done', 'stopped', 'failed', 'closed'] as const;

// In order of precedence: ended, the holds that features add, then nixie, limit and task.
export function listHoldReasons(): readonly TaskHoldReason[] {
  return ['ended', ...holdSources.list().map((source) => source.reason), 'nixie', 'limit', 'task'];
}

// One SQL check per reason, in the order of listHoldReasons, which the gate reads and every claim
// filter is built from. Each check is 1 when the hold stands and 0 when it does not. Each subquery
// takes an alias of its own, so the task ID of the calling query is never shadowed.
export function buildHoldChecks(
  taskID: Expression<unknown>,
): ReadonlyMap<TaskHoldReason, RawBuilder<unknown>> {
  const core: Readonly<Record<CoreHoldReason, RawBuilder<unknown>>> = {
    ended: sql`exists (select 1 from tasks as gate_task where gate_task.task_id = ${taskID} and gate_task.state in (${sql.join(endedStates)}))`,
    nixie: sql`(exists (select 1 from nixie_pause) and not exists (select 1 from pause_exemptions as gate_exempt where gate_exempt.task_id = ${taskID}))`,
    limit: sql`coalesce((select gate_limit.kind from records as gate_limit where gate_limit.thread = ${taskID} and gate_limit.kind in ('task.limit_reached', 'task.limits_raised') order by gate_limit.sequence desc limit 1) = 'task.limit_reached', 0)`,
    task: sql`exists (select 1 from tasks as gate_task where gate_task.task_id = ${taskID} and gate_task.state = 'paused')`,
  };

  return new Map<TaskHoldReason, RawBuilder<unknown>>([
    ['ended', core.ended],
    ...holdSources
      .list()
      .map((source): [string, RawBuilder<unknown>] => [source.reason, source.check(taskID)]),
    ['nixie', core.nixie],
    ['limit', core.limit],
    ['task', core.task],
  ]);
}
