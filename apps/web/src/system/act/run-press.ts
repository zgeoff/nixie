import type { InputOf, OperationName, ResultOf } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import type { NixieClient } from '../types.ts';
import { isUnanswered } from './is-unanswered.ts';
import type { PressEnd } from './types.ts';

export interface PressOptions {
  readonly clientActionID: string;

  // told before each wait for another try
  readonly onRetry: () => void;
}

const longestTryMs = 60_000;

// Sends one press until nixie answers it, for up to a minute, every time under the same ID. Throws
// what nixie refused at the door, such as an ended session.
export async function runPress<Name extends OperationName>(
  nixie: NixieClient,
  name: Name,
  input: InputOf<Name>,
  options: PressOptions,
): Promise<PressEnd<Name>> {
  const givesUpAtMs = nixie.now() + longestTryMs;
  const lapsed = Promise.withResolvers<PressEnd<Name>>();

  // A request can stay open with no answer, so the minute runs beside the tries.
  const stopTimer = nixie.startTimer(() => {
    lapsed.resolve({ kind: 'no-answer' });
  }, longestTryMs);

  try {
    return await Promise.race([
      lapsed.promise,
      sendUntilAnswered(nixie, givesUpAtMs, options.onRetry, () =>
        nixie.client.act(name, input, { clientActionID: options.clientActionID }),
      ),
    ]);
  } finally {
    stopTimer();
  }
}

async function sendUntilAnswered<Name extends OperationName>(
  nixie: NixieClient,
  givesUpAtMs: number,
  onRetry: () => void,
  send: () => Promise<ResultOf<Name>>,
): Promise<PressEnd<Name>> {
  for (let failures = 1; ; failures += 1) {
    const sent = await toSettledResult(send());

    if (sent.status === 'fulfilled') {
      return sent.value;
    }

    if (!isUnanswered(sent.reason)) {
      throw sent.reason;
    }

    const delayMs = 1000 * 2 ** (failures - 1);

    if (nixie.now() + delayMs >= givesUpAtMs) {
      return { kind: 'no-answer' };
    }

    onRetry();

    await waitForTimer(nixie, delayMs);

    // a page in the background wakes late
    if (nixie.now() >= givesUpAtMs) {
      return { kind: 'no-answer' };
    }
  }
}

function waitForTimer(nixie: NixieClient, delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    nixie.startTimer(resolve, delayMs);
  });
}
