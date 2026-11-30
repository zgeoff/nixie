import type { FeatureProcedures } from '@heynixie/api';
import type { SpendContext } from '../types';
import { createHostSpendProcedures } from './create-host-spend-procedures';
import { createSpendProcedures } from './create-spend-procedures';

// What the spend feature adds to the API when it is on: its procedures, over the stop and the
// gateway that the server built from the spendStop section.
export function buildSpendFeatureProcedures(
  spendContext: SpendContext,
): Pick<FeatureProcedures, 'spend' | 'hostSpend'> {
  return {
    spend: (context) => createSpendProcedures(context, spendContext),
    hostSpend: () => createHostSpendProcedures(spendContext),
  };
}
