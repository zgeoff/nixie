import type {
  KernelContext,
  KernelOperationEntry,
  KernelOpsKit,
  KernelReadTx,
} from '../../kernel-parts.ts';
import type { KernelScope, Operation, Question, QuestionsFilter } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';
import { pickActionGate, readActionCheck } from './read-action-check.ts';
import type { ActionGate } from './read-action-check.ts';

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
    apply: async (tx, filter) => {
      const ktx = kit.enter(tx);

      const questions = await kit.parts().questions.read(ktx, filter);

      const gate = pickActionGate(kit.context, ktx.wired, tx.action);

      return { kind: 'done', value: await readShown(kit.context, ktx, gate, questions) };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}

// The questions whose actions the caller may see.
async function readShown(
  context: KernelContext,
  ktx: KernelReadTx,
  gate: ActionGate | null,
  questions: readonly Question[],
): Promise<readonly Question[]> {
  if (gate === null || questions.length === 0) {
    return questions;
  }

  const rows = await ktx.db
    .selectFrom('kernel_actions')
    .select(['action_id', 'actor_id', 'cause', 'settled_event_id'])
    .where(
      'action_id',
      'in',
      questions.map((question) => question.actionID),
    )
    .execute();

  const isReadable = await readActionCheck(context, ktx, gate, rows);

  const shownIDs = new Set<string>();

  for (const row of rows) {
    const isShown = await isReadable(row);

    if (isShown) {
      shownIDs.add(row.action_id);
    }
  }

  return questions.filter((question) => shownIDs.has(question.actionID));
}
