import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';

// The answers of the spending procedures while the spend feature is off: each one checks the session,
// then says there is no stop and no limit. The spend module supplies the procedures of a nixie that
// has it on.
export function createSpendOffProcedures(context: APIContext) {
  const spend = apiImplementer.spend;

  return {
    read: spend.read.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      return { state: 'clear' as const, routes: [], providers: [] };
    }),

    counts: spend.counts.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      return { providers: [], routes: [], display: null };
    }),

    raise: spend.raise.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      return { state: 'clear' as const };
    }),

    setCount: spend.setCount.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      return { state: 'clear' as const };
    }),
  };
}
