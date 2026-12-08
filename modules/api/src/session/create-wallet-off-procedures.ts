import type { FeatureID } from '@heynixie/contract';
import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { refuseFeature } from '../utils/require-feature';

interface FeatureOffInput {
  readonly data: { readonly feature: FeatureID };
}

interface RefuseErrors {
  readonly UNAUTHORIZED: () => Error;
  readonly FEATURE_OFF: (input: FeatureOffInput) => Error;
}

// The answers of the wallet procedures while the wallet is off: each one checks the session, then
// refuses. The wallet module supplies the procedures of a nixie that has it on.
export function createWalletOffProcedures(context: APIContext) {
  const wallet = apiImplementer.wallet;

  const refuse = async (sessionToken: string | undefined, errors: RefuseErrors): Promise<never> => {
    await requireCaller(context, sessionToken, errors.UNAUTHORIZED);

    return refuseFeature('wallet', errors.FEATURE_OFF);
  };

  return {
    spending: wallet.spending.handler((options) =>
      refuse(options.context.sessionToken, options.errors),
    ),
    purchases: wallet.purchases.handler((options) =>
      refuse(options.context.sessionToken, options.errors),
    ),
    markNotCharged: wallet.markNotCharged.handler((options) =>
      refuse(options.context.sessionToken, options.errors),
    ),
  };
}
