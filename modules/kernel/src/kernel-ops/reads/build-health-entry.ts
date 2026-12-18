import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { Health, KernelScope, Operation } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import type { NoInput } from '../types.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

export function buildHealthEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<KernelScope, NoInput, Health> = {
    description:
      'Lists the background work that keeps failing, such as a mailbox that can not be read, with how often, since when and why. Work that succeeds again leaves the list.',
    input: KERNEL_OP_SCHEMAS.actorsRequest,
    output: KERNEL_OP_SCHEMAS.health,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List what keeps failing.', fields: [] }),
    apply: () => ({ kind: 'done', value: { failing: [...kit.context.failing.values()] } }),
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
