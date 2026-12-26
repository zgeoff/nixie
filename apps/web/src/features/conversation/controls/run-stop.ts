import { readRefusalKind } from '../../../system/act/read-refusal-kind.ts';
import { runOperation } from '../../../system/act/run-operation.ts';
import { runRead } from '../../../system/act/run-read.ts';
import type { Press } from '../../../system/act/types.ts';
import { buildAnswerInput } from '../../../system/questions/build-answer-input.ts';
import type { Question } from '../../../system/questions/types.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { NixieClient } from '../../../system/types.ts';

export interface StopPresses {
  readonly answer: Press<'kernel.answer'>;
  readonly pause: Press<'kernel.pause'>;
  readonly stop: Press<'conversation.stop'>;
  readonly stopWait: Press<'threads.stop-wait'>;
}

export interface AskedStop {
  readonly approvals: readonly Question[];

  // the queued sends that the question listed
  readonly sendIDs: readonly string[];

  // the triggers that a time fires. A wait for anything else, such as a mail, outlasts a stop
  readonly timerTriggers: readonly string[];
}

// Holds the conversation first, so nothing new begins, then ends the turn, calls off the sends and
// ends each timer that would wake the conversation.
export async function runStop(
  nixie: NixieClient,
  presses: StopPresses,
  asked: AskedStop,
): Promise<void> {
  await runOperation(presses.pause, {
    only: { type: 'threads.thread', id: CONVERSATION_THREAD_ID },
  });

  for (const question of asked.approvals) {
    const answer = await runOperation(
      presses.answer,
      buildAnswerInput(question, { choice: 'reject' }, [], 'The conversation was stopped.'),
    );

    if (answer.kind === 'ran' && answer.value.kind === 'closed') {
      continue;
    }

    if (
      answer.kind !== 'ran' ||
      answer.value.kind !== 'answered' ||
      answer.value.result.kind !== 'rejected'
    ) {
      throw new Error('The approval could not be cancelled.');
    }
  }

  await runOperation(presses.stop, { sendIDs: asked.sendIDs });

  const waits = await runRead(nixie, 'threads.list-waits', {});

  const timers = waits.filter(
    (wait) => wait.threadID === CONVERSATION_THREAD_ID && asked.timerTriggers.includes(wait.on),
  );

  for (const timer of timers) {
    await runStopWait(presses.stopWait, timer.triggerID);
  }
}

// A timer that ended since the page listed it needs no stop.
async function runStopWait(press: Press<'threads.stop-wait'>, triggerID: string): Promise<void> {
  try {
    await runOperation(press, { triggerID });
  } catch (error) {
    if (readRefusalKind(error) !== 'unknown-wait') {
      throw error;
    }
  }
}
