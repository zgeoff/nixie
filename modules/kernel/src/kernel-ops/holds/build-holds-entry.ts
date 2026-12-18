import { readHoldFacts } from '../../holds/read-holds.ts';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { Hold, KernelScope, Operation } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import type { NoInput } from '../types.ts';
import { HOLD_IMPACT } from './constants.ts';

export function buildHoldsEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<KernelScope, NoInput, readonly Hold[]> = {
    description: 'Lists what is paused or held, why, and since when.',
    input: KERNEL_OP_SCHEMAS.actorsRequest,
    output: KERNEL_OP_SCHEMAS.holds,
    impact: () => ({ ...HOLD_IMPACT, changesData: false }),
    describe: () => ({ sentence: 'List what is held.', fields: [] }),
    apply: async (tx) => {
      const facts = await readHoldFacts(kit.enter(tx));

      return { kind: 'done', value: facts.holds };
    },
  };

  return { operation, outside: null, impact: null };
}
