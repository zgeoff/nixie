import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelScope, Operation, Question, QuestionsFilter } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

const DESCRIPTION = [
  'Lists the questions nixie asked about actions, each with its description drawn now and its version, the choices it offers, the reason it was asked, the cause the action ran under, its expiry and its state.',
  'Filter by state, such as open, or by a cause, or name one question by its ID.',
  'To answer one, use kernel.answer with the description version you saw.',
].join(' ');

export function buildQuestionsEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<KernelScope, QuestionsFilter, readonly Question[]> = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.questionsFilter,
    output: KERNEL_OP_SCHEMAS.questions,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the questions nixie asked.', fields: [] }),
    apply: async (tx, filter) => ({
      kind: 'done',
      value: await kit.parts().questions.read(kit.enter(tx), filter),
    }),
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
