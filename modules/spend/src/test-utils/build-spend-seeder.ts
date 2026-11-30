import type { Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import { spendRouteHeldCodec } from '../record/spend-route-held-codec';
import { spendRouteStoppedCodec } from '../record/spend-route-stopped-codec';
import { spendStopClearedCodec } from '../record/spend-stop-cleared-codec';
import { spendStopTrippedCodec } from '../record/spend-stop-tripped-codec';

export interface SpendSeederDeps {
  readonly log: Log;
}

const definitions = { snapshotHash: 'sha256:test' };

export function buildSpendSeeder(deps: SpendSeederDeps) {
  return {
    // A standing spending stop with no nixie pause beside it: the row alone, as the projection folds it.
    stop: async (): Promise<void> => {
      await writeRecords(deps.log, [
        {
          kind: spendStopTrippedCodec.kind,
          definitions,
          payload: spendStopTrippedCodec.encode({ reason: 'lost', at: 1000 }),
        },
      ]);
    },

    // A route at its limit and a task that waits on it, with no nixie pause beside them
    routeHold: async (taskID: string, route: string): Promise<void> => {
      await writeRecords(deps.log, [
        {
          kind: spendRouteStoppedCodec.kind,
          definitions,
          payload: spendRouteStoppedCodec.encode({
            route,
            period: 'day',
            limit: 10,
            spent: 10,
            at: 1000,
            resetsAt: 2000,
          }),
        },
        {
          kind: spendRouteHeldCodec.kind,
          definitions,
          payload: spendRouteHeldCodec.encode({ taskID, route }),
        },
      ]);
    },

    // The clear of a spending stop, as a raise of the limit writes it.
    stopCleared: async (): Promise<void> => {
      await writeRecords(deps.log, [
        {
          kind: spendStopClearedCodec.kind,
          definitions,
          payload: spendStopClearedCodec.encode({ reason: 'raised' }),
        },
      ]);
    },
  };
}
