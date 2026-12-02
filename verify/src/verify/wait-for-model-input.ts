import { WringerError } from '@wringer/core';
import { monotonicClock } from './constants';
import { pickModelInputRefusal } from './pick-model-input-refusal';
import { pickProposalWaitStep } from './pick-proposal-wait-step';
import type { WaitClock } from './types';

interface ModelInputWait {
  readonly contains: string;
  readonly lacks?: string | undefined;
  readonly inSystem?: boolean | undefined;
  readonly waitMs?: number | undefined;
}

const defaultWaitMs = 10_000;

// Reads the model's last input until it holds the text and lacks the text in `lacks`, and fails
// with `check-failed` when it does not in time. The failure carries no input as data: the text in
// `lacks` may sit in it.
export async function waitForModelInput(
  readInput: () => Promise<{ readonly text: string }>,
  wait: ModelInputWait,
  clock: WaitClock = monotonicClock,
): Promise<{ text: string }> {
  const startedAtMs = clock.nowMs();

  for (;;) {
    const input = await readInput();

    const step = pickProposalWaitStep({
      refusal: pickModelInputRefusal(input.text, wait),
      waitMs: wait.waitMs ?? defaultWaitMs,
      startedAtMs,
      nowMs: clock.nowMs(),
    });

    if (step.kind === 'accept') {
      return { text: input.text };
    }

    if (step.kind === 'fail') {
      throw new WringerError('check-failed', { message: step.message });
    }

    await clock.sleep(step.sleepMs);
  }
}
