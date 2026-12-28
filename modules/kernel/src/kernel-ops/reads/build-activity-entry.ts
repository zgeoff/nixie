import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_TOOL_NAMES } from '../constants.ts';
import { ACTIVITY_SCAN_MOST, KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { pickActionGate } from './read-action-check.ts';
import { readActivityPage } from './read-activity-page.ts';

const DESCRIPTION = [
  'Lists the actions taken for {{ owner.name }}, a page at a time, each with a summary where it has one, who asked, why it was allowed or refused, what it read and how it ended.',
  'Use it when {{ owner.name }} asks what was done or why, so you answer from the record and not from what you remember.',
  'The summary can be null, such as for an action that was denied or stopped, only read something or was forgotten.',
  'What {{ owner.name }} only looked at is left out.',
].join(' ');

export const READ_IMPACT = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

// Each batch of a query opens its payloads in a few statements, and stays small enough to list its
// IDs in one.
const SCAN_BATCH = 500;

export function buildActivityEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.activity'] = {
    description: DESCRIPTION,
    toolName: KERNEL_TOOL_NAMES['kernel.activity'],
    input: KERNEL_OP_SCHEMAS.activityRequest,
    output: KERNEL_OP_SCHEMAS.activityPage,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List what nixie did and why.', fields: [] }),

    apply: async (tx, request) => {
      const ktx = kit.enter(tx);

      return {
        kind: 'done',
        value: await readActivityPage(kit.context, ktx, {
          request,
          readingID: tx.action.id,
          scanMost: ACTIVITY_SCAN_MOST,
          scanBatch: SCAN_BATCH,
          gate: pickActionGate(kit.context, ktx.wired, tx.action),
        }),
      };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
