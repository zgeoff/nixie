import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import { readQuestionAccess } from '../../questions/read-question-access.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';

const DESCRIPTION = [
  "Records that a question's card was on screen, so whoever asked can tell it was seen.",
  'Only the first time counts.',
].join(' ');

// The mark changes only the record of what the user looked at, so a client's mark is a look like a
// read, and activity leaves it out.
export function buildMarkSeenEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.mark-seen'] = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.markSeenRequest,
    output: KERNEL_OP_SCHEMAS.nothing,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Mark a question as seen.', fields: [] }),
    apply: async (tx, request) => {
      const ktx = kit.enter(tx);

      if (
        (await readQuestionAccess(ktx, kit.context, tx.action, request.questionID)) !== 'hidden'
      ) {
        await kit.parts().questions.markSeen(ktx, request.questionID);
      }

      return { kind: 'done', value: null };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false, isLook: true };
}
