import { hostImplementer } from '@heynixie/api';
import { writeHostSpendRaise } from '../raise/write-host-spend-raise';
import type { SpendContext } from '../types';

export function createHostSpendProcedures(spendContext: SpendContext) {
  const spend = hostImplementer.spend;

  return {
    raise: spend.raise.handler((options) =>
      writeHostSpendRaise(spendContext, { turns: options.input.turns }),
    ),
  };
}
