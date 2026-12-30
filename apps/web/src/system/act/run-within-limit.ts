import type { NixieClient } from '../types.ts';
import { NoAnswerError } from './no-answer-error.ts';

export interface AnswerLimit {
  readonly operation: string;

  // a minute, when left out
  readonly limitMs?: number;
  readonly signal?: AbortSignal;
}

const longestAnswerMs = 60_000;

// Answers what nixie answered to one request, or throws that no answer came once the limit passed,
// because a request can stay open for ever. An answer that comes later goes nowhere. The signal
// aborts at the limit, for a request that should stop then.
export async function runWithinLimit<Answer>(
  nixie: Pick<NixieClient, 'startTimer'>,
  limit: AnswerLimit,
  send: (signal: AbortSignal) => Promise<Answer>,
): Promise<Answer> {
  const link = new AbortController();

  const caller = limit.signal;

  const abort = (): void => {
    link.abort(caller?.reason);
  };

  if (caller?.aborted === true) {
    abort();
  } else {
    caller?.addEventListener('abort', abort, { once: true });
  }

  let stopTimer: (() => void) | undefined;

  const lapsed = new Promise<never>((_resolve, reject) => {
    stopTimer = nixie.startTimer(() => {
      reject(new NoAnswerError(limit.operation));

      link.abort();
    }, limit.limitMs ?? longestAnswerMs);
  });

  try {
    return await Promise.race([send(link.signal), lapsed]);
  } finally {
    stopTimer?.();
    caller?.removeEventListener('abort', abort);
  }
}
