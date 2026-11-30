import { withWriteTransaction } from '@heynixie/log/records';
import { buildMockGatewayStatus, buildMockPeriodStatus } from '@heynixie/models/test-utils';
import invariant from 'tiny-invariant';
import { holdTaskOnRoute } from '../route/hold-task-on-route';
import { getSettleOrderState } from '../stop/get-settle-order-state';
import { settleRouteStopsInTransaction } from '../stop/settle-route-stops-in-transaction';
import { writeSpendClearInTransaction } from '../stop/write-spend-clear-in-transaction';
import { writeSpendTripInTransaction } from '../stop/write-spend-trip-in-transaction';
import { buildSpendPeriods } from '../time/build-spend-periods';
import type { SpendContext } from '../types';
import { buildSpendFacts } from './build-spend-facts';

const dayMs = 86_400_000;

export function buildSpendSeeder(deps: SpendContext) {
  return {
    // A standing spending stop, which also pauses nixie when no pause stands, as a trip writes it.
    stop: async (): Promise<void> => {
      const isTripped = await withWriteTransaction(deps.log.writer, (tx) =>
        writeSpendTripInTransaction(tx, deps, { reason: 'lost', at: deps.clock.now() }),
      );

      invariant(isTripped, 'a spending stop already stands');
    },

    // A route at its limit and a task that waits on it, as the settle of the gateway's counts and
    // the hold of the task write them.
    routeHold: async (taskID: string, route: string): Promise<void> => {
      const nowMs = deps.clock.now();

      const resetsAt = new Date(nowMs + dayMs).toISOString();

      const day = buildMockPeriodStatus({
        resetsAt,
        dollars: 10,
        limit: 10,
        tripped: true,
        sinceMs: nowMs,
      });

      const month = buildMockPeriodStatus({
        resetsAt: new Date(nowMs + 30 * dayMs).toISOString(),
        limit: 600,
        cap: null,
      });

      const facts = buildSpendFacts({
        status: buildMockGatewayStatus({ routes: { [route]: { provider: 'main', day, month } } }),
        now: nowMs,
        statusAtMs: nowMs,
        order: getSettleOrderState(deps).settled + 1,
        periods: buildSpendPeriods(nowMs, 'UTC'),
      });

      await withWriteTransaction(deps.log.writer, (tx) =>
        settleRouteStopsInTransaction(tx, deps, facts),
      );

      const isHeld = await holdTaskOnRoute(deps, taskID, route);

      invariant(isHeld, 'the route has no stop to hold on');
    },

    // The clear of a spending stop, as a raise of the limit writes it.
    stopCleared: async (): Promise<void> => {
      const isCleared = await withWriteTransaction(deps.log.writer, (tx) =>
        writeSpendClearInTransaction(tx, deps, 'raised'),
      );

      invariant(isCleared, 'no spending stop stands to clear');
    },
  };
}
