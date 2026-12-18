import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations, KernelScope, ReadTx } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';

const DESCRIPTION = [
  'Withdraws an open question of yours, so it leaves the list, and returns withdrawn, or closed when it was already answered, expired or withdrawn.',
  'Use it when an action no longer fits, such as after the plan changed.',
  'You cannot withdraw a question that other work asked.',
].join(' ');

// Taking back a question stops an action that never ran, and the asker can act again, so it counts
// as undoable.
export function buildWithdrawEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.withdraw'] = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.withdrawRequest,
    output: KERNEL_OP_SCHEMAS.withdrawn,
    refusal: KERNEL_OP_SCHEMAS.notYours,
    describeRefusal: () => 'Only the work that asked a question can withdraw it.',
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: async (request, tx) => ({
      sentence: `Withdraw the question ${await readShortID(tx, request.questionID)}.`,
      fields: [],
    }),
    apply: async (tx, request) => {
      const state = await kit
        .parts()
        .questions.withdrawAsked(kit.enter(tx), request.questionID, tx.action);

      return state === 'not-yours'
        ? { kind: 'refused', refusal: { code: 'not-yours' } }
        : { kind: 'done', value: { state } };
    },
  };

  return { operation, outside: null, impact: null };
}

async function readShortID(tx: ReadTx<KernelScope>, questionID: string): Promise<string> {
  const row = await tx.db
    .selectFrom('kernel_questions')
    .select('short_id')
    .where('question_id', '=', questionID)
    .executeTakeFirst();

  return row?.short_id ?? questionID;
}
