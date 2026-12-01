import type { APIContext } from '@heynixie/api';
import { apiImplementer, requireCaller } from '@heynixie/api';
import { readSpendCounts } from '../counts/read-spend-counts';
import { writeSpendCountSet } from '../raise/write-spend-count-set';
import { writeSpendRaise } from '../raise/write-spend-raise';
import { readSpendStop } from '../stop/read-spend-stop';
import { readSpendTrips } from '../stop/read-spend-trips';
import type { SpendContext } from '../types';
import { toSpendStopResponse } from './to-spend-stop-response';

// The spend procedures of a nixie that has the spendStop section, over its gateway and its limits.
export function createSpendProcedures(context: APIContext, spendContext: SpendContext) {
  const spend = apiImplementer.spend;

  return {
    read: spend.read.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const stop = await readSpendStop(spendContext);
      const trips = await readSpendTrips(spendContext);

      return toSpendStopResponse(stop, trips);
    }),

    counts: spend.counts.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      return readSpendCounts(spendContext);
    }),

    raise: spend.raise.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const input = options.input;

      return writeSpendRaise(spendContext, {
        start: input.start,
        ...(input.route === undefined ? {} : { route: input.route }),
        ...(input.provider === undefined ? {} : { provider: input.provider }),
        ...(input.dollars === undefined ? {} : { dollars: input.dollars }),
        ...(input.turns === undefined ? {} : { turns: input.turns }),
        by: caller.identityID,
      });
    }),

    setCount: spend.setCount.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const input = options.input;

      return writeSpendCountSet(spendContext, {
        target:
          'route' in input
            ? { kind: 'route', id: input.route }
            : { kind: 'provider', id: input.provider },
        period: input.period,
        start: input.start,
        dollars: input.dollars,
        by: caller.identityID,
      });
    }),
  };
}
