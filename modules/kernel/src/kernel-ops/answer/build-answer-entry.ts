import { toTagged } from '@zgeoff/std';
import { isMatching } from 'ts-pattern';
import type { SubjectRef } from '../../core-tier/types.ts';
import type {
  KernelOperationEntry,
  KernelOpsKit,
  KernelReadTx,
  OutsideAction,
  OutsideResult,
} from '../../kernel-parts.ts';
import type {
  ActionID,
  Answer,
  AnswerResult,
  KernelScope,
  Operation,
  ReadTx,
} from '../../types.ts';
import { buildSharedAnswerResult } from '../decisions/build-shared-answer-result.ts';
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
    describe: (answer, tx) => describeAnswer(kit, answer, tx),
    apply: () => {
      throw new Error('kernel.answer runs as outside work, never in apply');
    },
  };

  return {
    operation,
    outside: (value, action) => runAnswer(kit, value, action),
    impact: (ktx, value, reads) => readAnswerImpact(kit, ktx, value, reads),
    readQuoted: (ktx, value) => readAnswered(ktx, KERNEL_OP_SCHEMAS.answer.parse(value).questionID),
  };
}

// The words of an edit on a private line, or on a line the card doesn't show, stay private in the
// answer's own record too.
async function describeAnswer(kit: KernelOpsKit, answer: Answer, tx: ReadTx<KernelScope>) {
  const row = await tx.db
    .selectFrom('kernel_questions')
    .select(['short_id'])
    .where('question_id', '=', answer.questionID)
    .executeTakeFirst();

  const edits = answer.edits ?? [];

  const isPrivate = await kit
    .parts()
    .questions.readHasPrivateEdit(kit.enterRead(tx), answer.questionID, edits);

  return {
    sentence: `Answer the question ${row?.short_id ?? answer.questionID} with ${answer.choice}.`,
    fields: [
      { label: 'Choice', value: answer.choice },
      ...(isPrivate ? [{ label: 'Changes', isPrivate: true as const }] : []),
    ],
  };
}

async function runAnswer(
  kit: KernelOpsKit,
  value: unknown,
  action: OutsideAction,
): Promise<OutsideResult> {
  const answer = KERNEL_OP_SCHEMAS.answer.parse(value);

  const answered = await kit.context.read((ktx) => readAnswered(ktx, answer.questionID));

  const sources =
    answered.length === 0 ? [] : [{ type: 'kernel.question', id: answer.questionID }, ...answered];

  const result = await kit
    .parts()
    .questions.answer(
      { actor: action.actor, presence: action.presence, cause: action.cause },
      answer,
      action.checkAgain,
    );

  // A stale answer gives back the card as it stands, which copies what it was drawn from.
  const drawnOn = result.kind === 'stale' ? await readCardSources(kit, answer.questionID) : [];

  const canRetry =
    result.kind === 'not-run' && result.result.kind === 'denied' && result.result.canRetry === true;

  const shared = buildSharedAnswerResult(result);

  // Nothing else keeps why an answer that ran nothing failed.
  const isReasonLeftOut =
    result.kind === 'not-run' && isMatching({ isPrivate: true }, result.result);

  return {
    applied: { kind: 'done', value: shared },
    ...(isReasonLeftOut ? { opened: { kind: 'done', value: result } } : {}),
    sources: [...sources, ...drawnOn],
    ...(canRetry ? { canRetry } : {}),
  };
}

// The action that the question is about, or none for an ID that names no question. Its answer holds
// the words the user changed.
async function readAnswered(
  ktx: KernelReadTx,
  questionID: Answer['questionID'],
): Promise<readonly SubjectRef[]> {
  const row = await ktx.db
    .selectFrom('kernel_questions')
    .select('action_id')
    .where('question_id', '=', questionID)
    .executeTakeFirst();

  return row === undefined ? [] : [{ type: 'kernel.action', id: row.action_id }];
}

function readCardSources(
  kit: KernelOpsKit,
  questionID: Answer['questionID'],
): Promise<readonly SubjectRef[]> {
  return kit.context.read(async (ktx) => {
    const row = await ktx.db
      .selectFrom('kernel_questions')
      .select(['action_id'])
      .where('question_id', '=', questionID)
      .executeTakeFirstOrThrow();

    const actionID = toTagged<ActionID>(row.action_id);
    const actions = kit.parts().actions;

    const stored = await actions.readInput(ktx, actionID);

    if (stored.kind !== 'present') {
      return [];
    }

    const drawn = await actions.redraw(ktx, actionID, stored.input);

    return drawn.reads;
  });
}
