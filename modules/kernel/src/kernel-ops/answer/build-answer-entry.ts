import type { SubjectRef } from '../../core-tier/types.ts';
import type {
  KernelOperationEntry,
  KernelOpsKit,
  OutsideAction,
  OutsideResult,
} from '../../kernel-parts.ts';
import type { Answer, AnswerResult, KernelScope, Operation, ReadTx } from '../../types.ts';
import { buildSharedAnswerResult } from '../decisions/build-shared-answer-result.ts';
import { ANSWER_ONLY_IMPACT } from '../decisions/pick-answer-impact.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { readAnswerImpact } from './read-answer-impact.ts';

const DESCRIPTION = [
  'Answers a question nixie asked about an action, and returns what the answer did with the result of the action it ran.',
  'Approve or reject a held action, or choose retry, happened or drop for a send whose outcome is unknown.',
  'Pass the description version you saw; when the question changed since, the answer comes back stale with the current description and runs nothing.',
  'Edits change only the fields the description marks editable.',
  'Choose later with a time to be asked again then. A reject and a later take a note, which the asker reads.',
  'To list the open questions, use kernel.questions.',
].join(' ');

// The free text in an answer, which no rule may read.
export const ANSWER_CONTENT = ['edits', 'note'] as const;

// Answering opens its own transactions, to resume the held action outside apply's, so it runs as
// the operation's outside work: the policy judges the answer first, then the answered action twice.
export function buildAnswerEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<KernelScope, Answer, AnswerResult> = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.answer,
    content: ANSWER_CONTENT,
    output: KERNEL_OP_SCHEMAS.answerResult,
    impact: () => ANSWER_ONLY_IMPACT,
    describe: (answer, tx) => describeAnswer(answer, tx),
    apply: () => {
      throw new Error('kernel.answer runs as outside work, never in apply');
    },
  };

  return {
    operation,
    outside: (value, action) => runAnswer(kit, value, action),
    impact: (ktx, value) => readAnswerImpact(kit, ktx, value),
  };
}

async function describeAnswer(answer: Answer, tx: ReadTx<KernelScope>) {
  const row = await tx.db
    .selectFrom('kernel_questions')
    .select(['short_id'])
    .where('question_id', '=', answer.questionID)
    .executeTakeFirst();

  return {
    sentence: `Answer the question ${row?.short_id ?? answer.questionID} with ${answer.choice}.`,
    fields: [{ label: 'Choice', value: answer.choice }],
  };
}

async function runAnswer(
  kit: KernelOpsKit,
  value: unknown,
  action: OutsideAction,
): Promise<OutsideResult> {
  const answer = KERNEL_OP_SCHEMAS.answer.parse(value);

  const sources = await kit.context.read(async (ktx): Promise<SubjectRef[]> => {
    const row = await ktx.db
      .selectFrom('kernel_questions')
      .select(['action_id'])
      .where('question_id', '=', answer.questionID)
      .executeTakeFirst();

    return row === undefined
      ? []
      : [
          { type: 'kernel.question', id: answer.questionID },
          { type: 'kernel.action', id: row.action_id },
        ];
  });

  const result = await kit
    .parts()
    .questions.answer({ actor: action.actor, presence: action.presence }, answer);

  return { applied: { kind: 'done', value: buildSharedAnswerResult(result) }, sources };
}
