import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { runApart } from '../act/run-apart.ts';
import type { JsonObject } from '../core-tier/types.ts';
import type { KernelContext, KernelParts, KernelReadTx } from '../kernel-parts.ts';
import { answerQuestion } from '../questions/answer-question.ts';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import type { QuestionID } from '../types.ts';
import { parseHeldAnswer } from './parse-held-answer.ts';
import { readActorHold } from './read-actor-hold.ts';
import { readHolds } from './read-holds.ts';
import type { HeldAnswerRow } from './types.ts';
import { writeHeldAnswerDropped } from './write-held-answer-dropped.ts';

// Gives each held answer again once nothing holds its work, with the same checks as the first time.
// One that no longer stands, such as for a card that changed, is dropped, and the question waits
// for the user again, with its full time to answer.
export async function runHeldAnswers(
  context: KernelContext,
  parts: KernelParts,
  write: KernelContext['write'],
  closing: AbortSignal,
): Promise<void> {
  const rows = await context.read((ktx) =>
    ktx.db
      .selectFrom('kernel_held_answers')
      .selectAll()
      .orderBy('at_ms')
      .orderBy('question_id')
      .execute(),
  );

  await runApart(rows.map((row) => () => runHeldAnswer(context, parts, { write, closing }, row)));
}

interface HeldAnswerRound {
  readonly write: KernelContext['write'];
  readonly closing: AbortSignal;
}

async function runHeldAnswer(
  context: KernelContext,
  parts: KernelParts,
  round: HeldAnswerRound,
  row: HeldAnswerRow,
): Promise<void> {
  const ready = await context.read((ktx) => readReadyAnswer(ktx, context, parts, row));

  // Once nixie begins to stop, the answer stays held for the next start.
  if (ready === null || round.closing.aborted) {
    return;
  }

  if (ready.kind === 'present') {
    const given = parseHeldAnswer(ready.payload);

    const result = await answerQuestion(
      { context, parts },
      { actor: given.actor, presence: given.presence, cause: given.cause },
      { ...given.answer, questionID: toTagged<QuestionID>(row.question_id) },
      { kind: 'held', atMs: row.at_ms, seq: ready.seq },
    );

    // The host is going down, or the work was held again meanwhile.
    if (result.kind === 'held' || (result.kind === 'not-run' && result.result.kind === 'stopped')) {
      return;
    }
  }

  await round.write((ktx) => writeHeldAnswerDropped(ktx, row));
}

type ReadyAnswer =
  | { readonly kind: 'present'; readonly payload: JsonObject; readonly seq: number }
  | { readonly kind: 'lost' };

// The answer as the user gave it, or null while something holds its work.
async function readReadyAnswer(
  ktx: KernelReadTx,
  context: KernelContext,
  parts: KernelParts,
  row: HeldAnswerRow,
): Promise<ReadyAnswer | null> {
  const isReady = await readIsReady(ktx, context, parts, row);

  if (!isReady) {
    return null;
  }

  const read = await context.log.readPayload(ktx.tx, row.event_id);

  if (read.kind !== 'present') {
    return { kind: 'lost' };
  }

  const envelope = await context.log.readEnvelope(ktx.tx, row.event_id);

  invariant(envelope !== null, 'an event with a payload is in the log');

  return { kind: 'present', payload: read.payload, seq: envelope.seq };
}

// Whether nothing holds the work that the answer lets go on.
async function readIsReady(
  ktx: KernelReadTx,
  context: KernelContext,
  parts: KernelParts,
  row: HeldAnswerRow,
): Promise<boolean> {
  const question = await ktx.db
    .selectFrom('kernel_questions')
    .select(['action_id', 'send_id', 'uses'])
    .where('question_id', '=', row.question_id)
    .executeTakeFirstOrThrow();

  if (question.send_id !== null) {
    const heldBy = await parts().sends.readAnswerHolds(
      ktx,
      QUESTION_SCHEMAS.sendID.parse(question.send_id),
    );

    return heldBy.length === 0;
  }

  const action = await parts().actions.readAction(ktx, toTagged(question.action_id));

  const uses = question.uses === null ? [] : QUESTION_SCHEMAS.uses.parse(JSON.parse(question.uses));

  const holds = await readHolds(ktx, [...(action?.cause ?? []), ...uses]);

  if (holds.length > 0 || action === null) {
    return holds.length === 0;
  }

  const unbound = await readActorHold(ktx, context, {
    actorID: action.actor.id,
    cause: action.cause,
  });

  return unbound === null;
}
