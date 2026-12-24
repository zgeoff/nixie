import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';
import { readStatus } from './read-status.ts';

const DESCRIPTION = [
  'Says what stands in the way of work: what is paused or held, why and since when, the background work that keeps failing, with how many times, since when and the latest reason, and each feature that nixie left out, with the reason.',
  'Use it when {{ owner.name }} asks what is wrong, or why something has not happened.',
  'An entry of failing with send is an action that waits to go out, because the rules could not be checked. An entry with untilRestart is an index in memory that stopped, and misses anything newer until nixie restarts. An entry with needsRebuild is a list that lacks something nixie could not read, and nixie rebuilds it at each start. An entry with notRetried failed once, and nixie does not try it again. nixie keeps trying every other entry on its own.',
].join(' ');

export function buildStatusEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.status'] = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.actorsRequest,
    output: KERNEL_OP_SCHEMAS.status,
    impact: () => READ_IMPACT,
    describe: () => ({
      sentence: 'List what is held, what keeps failing and what was left out.',
      fields: [],
    }),
    apply: async (tx) => {
      const status = await readStatus(kit.enter(tx), kit.context);

      return { kind: 'done', value: status };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
