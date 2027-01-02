import { buildStoredFields } from '../../act/build-stored-fields.ts';
import type {
  KernelOperationEntry,
  KernelOpsKit,
  KernelReadTx,
  OutsideAction,
  OutsideResult,
} from '../../kernel-parts.ts';
import { readQuestionAccess } from '../../questions/read-question-access.ts';
import type { Answer, AnswerResult, KernelScope, Operation, ReadTx } from '../../types.ts';
import { ANSWER_ONLY_IMPACT } from '../decisions/pick-answer-impact.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { readAnswerImpact } from './read-answer-impact.ts';

const DESCRIPTION = [
  'Answers a question nixie asked about an action, and returns what the answer did with the result of the action it ran.',
  'Approve or reject a held action, or choose retry, happened or drop for a send whose outcome is unknown.',
  'Pass the description version you saw; when the question changed since, the answer comes back stale with the current description and runs nothing.',
  'Edits change only the fields the description marks editable.',
  'To list the open questions, use kernel.questions.',
].join(' ');

// Answering opens its own transactions, to resume the held action outside apply's, so it runs as
// the operation's outside work: the policy judges the answer first, then the answered action twice.
export function buildAnswerEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<KernelScope, Answer, AnswerResult> = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.answer,
    content: ['edits'],
    output: KERNEL_OP_SCHEMAS.answerResult,
    impact: () => ANSWER_ONLY_IMPACT,
    describe: describeAnswer,
    apply: () => {
      throw new Error('kernel.answer runs as outside work, never in apply');
    },
  };

  return {
    operation,
    outside: (value, action) => runAnswer(kit, value, action),
    impact: (ktx, value, reads, viewer) => readAnswerImpact(kit, ktx, value, { reads, viewer }),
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

  const answered = await kit.context.read(async (ktx) =>
    (await readQuestionAccess(ktx, kit.context, action, answer.questionID)) === 'answer'
      ? readAnswered(ktx, answer.questionID)
      : undefined,
  );

  if (answered === undefined) {
    return {
      applied: { kind: 'done', value: { kind: 'unknown', questionID: answer.questionID } },
      sources: [],
    };
  }

  const sources = [
    { type: 'kernel.question', id: answer.questionID },
    { type: 'kernel.action', id: answered.actionID },
  ];

  const secret = kit.context.operations.get(answered.operation)?.operation.secret?.output ?? [];

  const result = await kit.parts().questions.answer(
    {
      actor: action.actor,
      presence: action.presence,
      cause: action.cause,
      reads: sources,
      ...(action.work === undefined ? {} : { work: action.work }),
    },
    answer,
    action.checkAgain,
  );

  const canRetry =
    result.kind === 'not-run' && result.result.kind === 'denied' && result.result.canRetry === true;

  const storedValue =
    secret.length > 0 && result.kind === 'answered' && result.result.kind === 'done'
      ? {
          value: {
            ...result,
            result: { ...result.result, value: buildStoredFields(result.result.value, secret) },
          },
        }
      : undefined;

  return {
    applied: { kind: 'done', value: result },
    sources: result.kind === 'unknown' ? [] : sources,
    ...(canRetry ? { canRetry } : {}),
    ...(storedValue === undefined ? {} : { storedValue }),
  };
}

function readAnswered(ktx: KernelReadTx, questionID: Answer['questionID']) {
  return ktx.db
    .selectFrom('kernel_questions')
    .innerJoin('kernel_actions', 'kernel_actions.action_id', 'kernel_questions.action_id')
    .select(['kernel_questions.action_id as actionID', 'kernel_actions.operation'])
    .where('question_id', '=', questionID)
    .executeTakeFirst();
}
