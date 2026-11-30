import { spendRouteHeldCodec } from '../pause/spend-route-held-codec';
import { spendRouteStoppedCodec } from '../pause/spend-route-stopped-codec';
import type { LogSeederDeps } from './log-seeder-deps';
import { seedRecord } from './seed-record';

interface SpendRouteHoldInput {
  readonly taskID: string;
  readonly route: string;
}

// A route that stands stopped at its day limit, with a task held on it, as a trip of the route
// writes them.
export async function seedSpendRouteHold(deps: LogSeederDeps, input: SpendRouteHoldInput) {
  await seedRecord(deps, {
    kind: spendRouteStoppedCodec.kind,
    payload: spendRouteStoppedCodec.encode({
      route: input.route,
      period: 'day',
      limit: 40,
      spent: 41,
      at: 1,
      resetsAt: Date.parse('2099-01-01T00:00:00Z'),
    }),
  });

  await seedRecord(deps, {
    kind: spendRouteHeldCodec.kind,
    payload: spendRouteHeldCodec.encode({ taskID: input.taskID, route: input.route }),
  });
}
