import type { ActAnswerOf, ActRequestOptions, InputOf, OperationName } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import type { NixieClient } from '../types.ts';
import { isUnanswered } from './is-unanswered.ts';

export interface PressOptions {
  // null for an operation whose answer nixie keeps no copy of, such as one that shows a secret. A
  // repeat of it runs again.
  readonly clientActionID: string | null;

  // the passkey tap that nixie asked for
  readonly tap?: ActRequestOptions['tap'];

  // told before each wait for another try
  readonly onRetry: () => void;
}

type SentEnd<Name extends OperationName> = ActAnswerOf<Name> | { readonly kind: 'no-answer' };

const longestTryMs = 60_000;

// Sends one press until nixie answers it, for up to a minute, every time under the same ID. Throws
// what nixie refused at the door, such as an ended session.
export async function runPress<Name extends OperationName>(
  nixie: NixieClient,
  name: Name,
  input: InputOf<Name>,
  options: PressOptions,
): Promise<SentEnd<Name>> {
  const limit = { atMs: nixie.now() + longestTryMs, hasPassed: false };
  let stopTimer: (() => void) | undefined;

  // A request can stay open with no answer, so the minute runs beside the tries.
  const lapsed = new Promise<SentEnd<Name>>((resolve) => {
    stopTimer = nixie.startTimer(() => {
      limit.hasPassed = true;

      resolve({ kind: 'no-answer' });
    }, longestTryMs);
  });

  try {
    return await Promise.race([
      lapsed,
      sendUntilAnswered(nixie, limit, options.onRetry, () =>
        nixie.client.act(name, input, {
          ...(options.clientActionID === null ? {} : { clientActionID: options.clientActionID }),
          ...(options.tap === undefined ? {} : { tap: options.tap }),
        }),
      ),
    ]);
  } finally {
    stopTimer?.();
  }
}

interface TryLimit {
  readonly atMs: number;

  // the device's clock can move back, so the timer's word counts too
  readonly hasPassed: boolean;
}

async function sendUntilAnswered<Name extends OperationName>(
  nixie: NixieClient,
  limit: TryLimit,
  onRetry: () => void,
  send: () => Promise<ActAnswerOf<Name>>,
): Promise<SentEnd<Name>> {
  for (let failures = 1; ; failures += 1) {
    const sent = await toSettledResult(send());

    if (sent.status === 'fulfilled') {
      return sent.value;
    }

    if (!isUnanswered(sent.reason)) {
      throw sent.reason;
    }

    const delayMs = 1000 * 2 ** (failures - 1);

    if (limit.hasPassed || nixie.now() + delayMs >= limit.atMs) {
      return { kind: 'no-answer' };
    }

    onRetry();

    await waitForTimer(nixie, delayMs);

    // a page in the background wakes late
    if (limit.hasPassed || nixie.now() >= limit.atMs) {
      return { kind: 'no-answer' };
    }
  }
}

function waitForTimer(nixie: NixieClient, delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    nixie.startTimer(resolve, delayMs);
  });
}
