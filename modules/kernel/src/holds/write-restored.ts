import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { FORGOTTEN_REASON } from '../act/constants.ts';
import { readIsActionForgotten } from '../act/read-is-action-forgotten.ts';
import { writeSettled } from '../act/write-settled.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { Closing } from '../questions/close-question.ts';
import { closeQuestion } from '../questions/close-question.ts';
import { readSendRow } from '../sends/steps/read-send-row.ts';
import { writeSendLost } from '../sends/steps/write-send-lost.ts';
import { writeSendOutcome } from '../sends/steps/write-send-outcome.ts';
import { writeSendWorking } from '../sends/steps/write-send-working.ts';
import type { SendRow, SendsDeps } from '../sends/types.ts';
import type { ActionID } from '../types.ts';
import { EVERYTHING, HOLD_KINDS, RESTORED_REASON } from './constants.ts';
import { writeHeldAnswerDropped } from './write-held-answer-dropped.ts';
import { writeHold } from './write-hold.ts';

export interface StoreCopy {
  readonly copyID: string;
  readonly takenAtMs: number;
}

// The store is an old copy, so what was about to go out may have gone since. Each open send counts as
// one that may have gone, and its probe goes first once the user resumes nixie. No work starts before
// the store's mark is gone, so a start cut in between runs this again.
export async function writeRestored(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  copy: StoreCopy,
): Promise<void> {
  await closeErasedActions(ktx, deps);

  const heldAnswers = await ktx.db
    .selectFrom('kernel_held_answers')
    .selectAll()
    .orderBy('at_ms')
    .orderBy('question_id')
    .execute();

  for (const row of heldAnswers) {
    await writeHeldAnswerDropped(ktx, row);
  }

  await ktx.append({
    kind: HOLD_KINDS.restored,
    subject: { type: 'kernel.hold', id: copy.copyID },
    clear: { copyID: copy.copyID, takenAtMs: copy.takenAtMs },
  });

  await writeHold(deps.context, ktx, {
    kind: 'held',
    subject: EVERYTHING,
    reason: RESTORED_REASON,
  });

  const open = await ktx.db
    .selectFrom('kernel_sends')
    .selectAll()
    .where('state', 'in', ['queued', 'attempting', 'waiting-answer', 'unknown', 'working'])
    .orderBy('queued_at_ms')
    .orderBy('send_id')
    .execute();

  for (const row of open) {
    const isForgotten = await writeRestoredSend(ktx, deps, row, copy.takenAtMs);

    const question = await ktx.db
      .selectFrom('kernel_questions')
      .selectAll()
      .where('send_id', '=', row.send_id)
      .where('state', '=', 'open')
      .executeTakeFirst();

    // The send has moved on by now, so closing its question changes nothing else.
    if (question !== undefined) {
      const subject = { type: 'kernel.action', id: row.action_id };

      const closing: Closing = isForgotten
        ? { kind: 'withdrawn', by: { kind: 'forget', subject } }
        : { kind: 'expired', source: 'policy' };

      await closeQuestion(ktx, deps.parts, question, closing);
    }
  }

  await withdrawForgottenQuestions(ktx, deps);
}

// A newer key ring can erase the action without bringing along its final settlement.
// Replay needs a terminal state, but no readable result or new notice.
async function closeErasedActions(ktx: KernelWriteTx, deps: SendsDeps): Promise<void> {
  const unfinished = await ktx.db
    .selectFrom('kernel_actions')
    .select('action_id')
    .where('state', 'in', ['preparing', 'asked', 'sending'])
    .orderBy('started_seq')
    .execute();

  for (const row of unfinished) {
    const actionID = toTagged<ActionID>(row.action_id);
    const subject = { type: 'kernel.action', id: actionID };

    const erased = await deps.context.log.readIsErased(ktx.tx, subject);

    if (erased) {
      await writeSettled(ktx, actionID, { kind: 'failed', actionID, reason: FORGOTTEN_REASON }, []);

      await deps.context.log.erase(
        ktx.tx,
        { subject },
        {
          actorID: deps.context.yourActorID,
          atMs: ktx.nowMs,
        },
      );
    }
  }
}

// Returns whether a forget made since the copy ended the send.
async function writeRestoredSend(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  held: SendRow,
  takenAtMs: number,
): Promise<boolean> {
  await ktx.append({
    kind: 'kernel.send-restored',
    subject: { type: 'kernel.send', id: held.send_id },
    clear: { takenAtMs },
  });

  const row = await readSendRow(ktx, held.send_id);

  invariant(row !== undefined, 'a send that was restored is still recorded');

  const isForgotten = await readIsActionForgotten(
    deps.context.log,
    ktx,
    toTagged<ActionID>(row.action_id),
  );

  if (isForgotten) {
    await writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by: 'forget' });
  } else if (row.state === 'working') {
    await writeSendWorking(ktx, deps, row, ktx.nowMs);
  } else {
    await writeSendLost(ktx, deps, row);
  }

  return isForgotten;
}

// What was forgotten since the copy was taken is gone from it too, so a question about it would
// show a card with no words.
async function withdrawForgottenQuestions(ktx: KernelWriteTx, deps: SendsDeps): Promise<void> {
  const open = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('state', '=', 'open')
    .orderBy('raised_at_ms')
    .orderBy('question_id')
    .execute();

  for (const question of open) {
    const subject = { type: 'kernel.action', id: question.action_id };

    const card = await deps.context.log.readPayload(ktx.tx, question.raised_event_id);

    const isForgotten = await readIsActionForgotten(
      deps.context.log,
      ktx,
      toTagged<ActionID>(question.action_id),
    );

    if (isForgotten || card.kind === 'erased') {
      await closeQuestion(ktx, deps.parts, question, {
        kind: 'withdrawn',
        by: { kind: 'forget', subject },
        actionAlreadyErased: await deps.context.log.readIsErased(ktx.tx, subject),
      });
    }
  }
}
