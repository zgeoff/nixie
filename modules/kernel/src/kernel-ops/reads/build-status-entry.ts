import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_TOOL_NAMES } from '../constants.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';
import { readStatus } from './read-status.ts';

const DESCRIPTION = [
  'Says what stands in the way of work: what is paused or held, what keeps failing, which features were left out, and which places the rules keep background work from, each with the reason.',
  'Use it when {{ owner.name }} asks what is wrong, or why something has not happened.',
  'To see what was done, use actions_list.',
  "An entry in failing is tried again on its own, unless it has one of these marks. untilRestart means an index that a search uses has stopped, and misses anything newer until nixie restarts. needsRebuild means a list lacks something that can't be read, and is rebuilt at each start. notRetried means it failed once and is not tried again.",
  'An entry with send is an action that waits to go out, because the rules could not be checked.',
].join(' ');

export function buildStatusEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.status'] = {
    description: DESCRIPTION,
    toolName: KERNEL_TOOL_NAMES['kernel.status'],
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
