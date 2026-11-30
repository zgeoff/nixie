import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { refuseFeature } from '../utils/require-feature';

// The answers of the spending procedures while the spend feature is off: each one checks the
// session, then refuses. The spend module supplies the procedures of a nixie that has it on.
export function createSpendOffProcedures(context: APIContext) {
  const spend = apiImplementer.spend;

  return {
    read: spend.read.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('spend', options.errors.FEATURE_OFF);
    }),

    counts: spend.counts.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('spend', options.errors.FEATURE_OFF);
    }),

    raise: spend.raise.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('spend', options.errors.FEATURE_OFF);
    }),

    setCount: spend.setCount.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('spend', options.errors.FEATURE_OFF);
    }),
  };
}
