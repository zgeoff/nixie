import { readHoldFacts } from '../../holds/read-holds.ts';
import { readFailing } from '../../host/read-failing.ts';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

export function buildStatusEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.status'] = {
    description:
      'Says what stands in the way of work: what is paused or held, why and since when, and the background work that keeps failing, such as a mailbox that can not be read, with how often, since when and why. Work that succeeds again leaves the list.',
    input: KERNEL_OP_SCHEMAS.actorsRequest,
    output: KERNEL_OP_SCHEMAS.status,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List what is held and what keeps failing.', fields: [] }),
    apply: async (tx) => {
      const facts = await readHoldFacts(kit.enter(tx));

      return {
        kind: 'done',
        value: { holds: facts.holds, failing: readFailing(kit.context) },
      };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
