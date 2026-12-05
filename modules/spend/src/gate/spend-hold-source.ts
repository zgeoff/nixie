import type { HoldSource } from '@heynixie/tasks/task';
import { sql } from 'kysely';
import { readSpendHoldSince } from '../stop/read-spend-hold-since';
import { readSpendStopSince } from '../stop/read-spend-stop-since';

// The hold that the spending stop puts on a task: the stop's row stands, whatever the exemptions of
// nixie's pause, or the task waits on a route or a provider whose own stop stands. The global stop's
// time comes first, then the time of the hold of the task's route.
export const spendHoldSource: HoldSource = {
  reason: 'spend',
  check: (taskID) =>
    sql`(exists (select 1 from spend_stop) or exists (select 1 from spend_route_holds as gate_hold join spend_route_stops as gate_route on gate_route.route_id = gate_hold.route_id where gate_hold.task_id = ${taskID}) or exists (select 1 from spend_provider_holds as gate_provider_hold join spend_provider_stops as gate_provider on gate_provider.provider_id = gate_provider_hold.provider_id where gate_provider_hold.task_id = ${taskID}))`,
  tables: [
    'spend_stop',
    'spend_route_holds',
    'spend_route_stops',
    'spend_provider_holds',
    'spend_provider_stops',
  ],
  readSince: async (db, taskID) => {
    const stopSince = await readSpendStopSince(db);

    return stopSince ?? readSpendHoldSince(db, taskID);
  },
};
