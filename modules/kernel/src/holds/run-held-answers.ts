import { toTagged } from '@zgeoff/std';
import { runApart } from '../act/run-apart.ts';
import type { PayloadRead } from '../core-tier/types.ts';
import type { KernelContext, KernelParts, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import { answerQuestion } from '../questions/answer-question.ts';
import { pickRestartedExpiry } from '../questions/decisions/pick-restarted-expiry.ts';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import type { QuestionID } from '../types.ts';
import { ANSWER_HELD_PAYLOAD, HELD_ANSWER_DROPPED } from './constants.ts';
import { readHolds } from './read-holds.ts';
import type { HoldsTables } from './types.ts';

// Gives each held answer again once nothing holds its work, with the same checks as the first time.
// One that no longer stands, such as for a card that changed, is dropped, and the question waits
// for the user again, with its full time to answer.
export async function runHeldAnswers(
  context: KernelContext,
  parts: KernelParts,
  write: KernelContext['write'],
): Promise<void> {
  const rows = await context.read((ktx) =>
    ktx.db
      .selectFrom('kernel_held_answers')
      .selectAll()
      .orderBy('at_ms')
      .orderBy('question_id')
      .execute(),
  );

  await runApart(rows.map((row) => () => runHeldAnswer(context, parts, write, row)));
}

type HeldAnswerRow = HoldsTables['kernel_held_answers'];

async function runHeldAnswer(
  context: KernelContext,
  parts: KernelParts,
  write: KernelContext['write'],
  row: HeldAnswerRow,
): Promise<void> {
  const payload = await context.read((ktx) => readReadyPayload(ktx, context, parts, row));

  if (payload === null) {
    return;
  }

  if (payload.kind === 'present') {
    const given = ANSWER_HELD_PAYLOAD.parse(payload.payload);

    const result = await answerQuestion(
      { context, parts },
      { actor: given.actor, presence: given.presence },
      { ...given.answer, questionID: toTagged<QuestionID>(row.question_id) },
      row.at_ms,
    );

    // The host is going down, or the work was held again meanwhile.
    if (result.kind === 'held' || (result.kind === 'not-run' && result.result.kind === 'stopped')) {
      return;
    }
  }

  await write((ktx) => writeDropped(ktx, row));
}

// The answer as the user gave it, or null while something holds its work.
async function readReadyPayload(
  ktx: KernelReadTx,
  context: KernelContext,
  parts: KernelParts,
  row: HeldAnswerRow,
): Promise<PayloadRead | null> {
  const question = await ktx.db
    .selectFrom('kernel_questions')
    .select(['action_id', 'uses'])
    .where('question_id', '=', row.question_id)
    .executeTakeFirstOrThrow();

  const action = await parts().actions.readAction(ktx, toTagged(question.action_id));

  const uses = question.uses === null ? [] : QUESTION_SCHEMAS.uses.parse(JSON.parse(question.uses));

  const holds = await readHolds(ktx, [...(action?.cause ?? []), ...uses]);

  return holds.length === 0 ? context.log.readPayload(ktx.tx, row.event_id) : null;
}

// Does nothing once the answer has left the held ones, as an approval that ran has.
async function writeDropped(ktx: KernelWriteTx, row: HeldAnswerRow): Promise<void> {
  const left = await ktx.db
    .selectFrom('kernel_held_answers')
    .select('question_id')
    .where('event_id', '=', row.event_id)
    .executeTakeFirst();

  if (left === undefined) {
    return;
  }

  const question = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('question_id', '=', row.question_id)
    .executeTakeFirstOrThrow();

  const expiry = pickRestartedExpiry(question, ktx.nowMs);

  await ktx.append({
    kind: HELD_ANSWER_DROPPED,
    subject: { type: 'kernel.question', id: row.question_id },
    ...(question.state === 'open'
      ? {
          clear: {
            asksAgain: {
              atMs: ktx.nowMs,
              expiresAtMs: expiry?.atMs ?? null,
              expirySource: expiry?.source ?? null,
            },
          },
        }
      : {}),
  });
}
