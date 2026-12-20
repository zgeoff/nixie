import { match } from 'ts-pattern';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';

// v1's words, which the model already knows this tool by.
const DESCRIPTION = [
  "Withdraws an open proposal of yours, so it leaves {{ owner.name }}'s list, and returns withdrawn, or closed when it was already answered, lapsed or withdrawn.",
  'Use it when a proposal no longer fits, such as after {{ owner.name }} changed the plan.',
  'When a task of yours also backs the same proposal, it stays open for that task.',
  'You cannot withdraw a proposal that only another task made.',
].join(' ');

const NOT_YOURS = 'you have no proposal with that ID';
const NOT_WITHDRAWABLE = 'that proposal cannot be withdrawn';

// Taking back a question stops an action that never ran, and the asker can act again, so it counts
// as undoable.
export function buildWithdrawEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.withdraw'] = {
    description: DESCRIPTION,
    toolName: 'proposal_withdraw',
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
