import type { InputOf, OperationName } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import type { NixieClient } from '../types.ts';
import { isUnanswered } from './is-unanswered.ts';
import type { PressEnd } from './types.ts';

export interface PressOptions {
  readonly clientActionID: string;

  // told before each wait for another try
  readonly onRetry: () => void;
}

const longestRetryMs = 60_000;

// Sends one press until nixie answers it, for up to a minute, every time under the same ID. Throws
// what nixie refused at the door, such as an ended session.
export async function runPress<Name extends OperationName>(
  nixie: NixieClient,
  name: Name,
  input: InputOf<Name>,
  options: PressOptions,
): Promise<PressEnd<Name>> {
  const pressedAtMs = nixie.now();

  for (let failures = 1; ; failures += 1) {
    const sent = await toSettledResult(
      nixie.client.act(name, input, { clientActionID: options.clientActionID }),
    );

    if (sent.status === 'fulfilled') {
      return sent.value;
    }

    if (!isUnanswered(sent.reason)) {
      throw sent.reason;
    }

    const delayMs = 1000 * 2 ** (failures - 1);

    if (nixie.now() + delayMs - pressedAtMs > longestRetryMs) {
      return { kind: 'no-answer' };
    }

    options.onRetry();

    await waitForTimer(nixie, delayMs);
  }
}

function waitForTimer(nixie: NixieClient, delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    nixie.startTimer(resolve, delayMs);
  });
}
