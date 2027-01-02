import { toErrorFields } from '@heynixie/logger';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { describeError } from '../act/describe-error.ts';
import { runApart } from '../act/run-apart.ts';
import type { JsonObject } from '../core-tier/types.ts';
import { KERNEL_DUE_LOOP } from '../host/constants.ts';
import type { KernelContext, KernelParts, KernelReadTx } from '../kernel-parts.ts';
import { answerQuestion } from '../questions/answer-question.ts';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import type { QuestionID, WorkScope } from '../types.ts';
import { ANSWER_HELD } from './constants.ts';
import { parseHeldAnswer } from './parse-held-answer.ts';
import { parseHoldClear } from './parse-hold-clear.ts';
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
    const waiting = Promise.withResolvers<null>();

    const answering = answerQuestion(
      { context, parts },
      {
        actor: given.actor,
        presence: given.presence,
        cause: given.cause,
        ...(ready.work === null ? {} : { work: ready.work }),
      },
      { ...given.answer, questionID: toTagged<QuestionID>(row.question_id) },
      {
        kind: 'held',
        atMs: row.at_ms,
        seq: ready.seq,
        onWaiting: () => {
          waiting.resolve(null);
        },
      },
    );

    const result = await Promise.race([answering, waiting.promise]);

    // A claimed approval that waits for who asked goes on beside the round, so it holds back no
    // other due work. Its question is closed, so no round gives it again, and a stop still waits
    // for it as for any action under way.
    if (result === null) {
      void recordLaterFailure(context, answering);

      return;
    }

    // The host is going down, or the work was held again meanwhile.
    if (result.kind === 'held' || (result.kind === 'not-run' && result.result.kind === 'stopped')) {
      return;
    }
  }

  await round.write((ktx) => writeHeldAnswerDropped(ktx, row));
}

type ReadyAnswer =
  | {
      readonly kind: 'present';
      readonly payload: JsonObject;
      readonly seq: number;
      readonly work: WorkScope | null;
    }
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

  const work = parseHoldClear(ANSWER_HELD, envelope.clear).work;

  return { kind: 'present', payload: read.payload, seq: envelope.seq, work };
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
    const choice = await readHeldChoice(ktx, context, row);

    const heldBy = await parts().sends.readAnswerHolds(
      ktx,
      QUESTION_SCHEMAS.sendID.parse(question.send_id),
      choice,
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

// Null once a forget took the answer's words.
async function readHeldChoice(
  ktx: KernelReadTx,
  context: KernelContext,
  row: HeldAnswerRow,
): Promise<string | null> {
  const read = await context.log.readPayload(ktx.tx, row.event_id);

  return read.kind === 'present' ? parseHeldAnswer(read.payload).answer.choice : null;
}

// No round awaits the approval any more, so its failure is recorded as the loop's.
async function recordLaterFailure(context: KernelContext, work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch (error) {
    // A stop cuts work off, which is no failure of it.
    if (context.signal.aborted) {
      return;
    }

    await context.failures.recordFailure({
      worker: KERNEL_DUE_LOOP,
      reason: describeError(error),
      error: toErrorFields(error),
    });
  }
}
