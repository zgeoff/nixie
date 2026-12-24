import { match } from 'ts-pattern';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_TOOL_NAMES } from '../constants.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';

const DESCRIPTION = [
  'Withdraws an open question that the caller asked, and returns withdrawn, or closed when it was already answered, lapsed or withdrawn.',
  'A question that only another cause asked is refused.',
].join(' ');

const NOT_YOURS = 'you have no proposal with that ID';
const NOT_WITHDRAWABLE = 'that proposal cannot be withdrawn';

// Taking back a question stops an action that never ran, and the asker can act again, so it counts
// as undoable.
export function buildWithdrawEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.withdraw'] = {
    description: DESCRIPTION,
    toolName: KERNEL_TOOL_NAMES['kernel.withdraw'],
    input: KERNEL_OP_SCHEMAS.withdrawRequest,
    output: KERNEL_OP_SCHEMAS.withdrawResult,
    refusal: KERNEL_OP_SCHEMAS.withdrawRefusal,
    describeRefusal: (refusal) => refusal.message,
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (request) => ({
      sentence: `Withdraw the question ${request.proposalID}.`,
      fields: [],
    }),
    apply: async (tx, request) => {
      const withdrawn = await kit
        .parts()
        .questions.withdrawAsked(kit.enter(tx), request.proposalID, tx.action);

      return match(withdrawn)
        .with('withdrawn', 'closed', (status) => ({ kind: 'done', value: { status } }) as const)
        .with(
          'not-yours',
          () => ({ kind: 'refused', refusal: { code: 'not-yours', message: NOT_YOURS } }) as const,
        )
        .with(
          'not-withdrawable',
          () =>
            ({
              kind: 'refused',
              refusal: { code: 'not-withdrawable', message: NOT_WITHDRAWABLE },
            }) as const,
        )
        .exhaustive();
    },
  };

  return { operation, outside: null, impact: null };
}
