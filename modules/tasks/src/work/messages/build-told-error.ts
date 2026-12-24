import type { TurnFailure } from '@heynixie/agent';
import type { SubjectRef } from '@heynixie/kernel';
import { cutLastError } from './cut-last-error.ts';

interface ToldError {
  readonly lastError: string | null;

  // What the message that tells the error copies for it.
  readonly copies: readonly SubjectRef[];
}

// The last error of a failed turn, as a message to the conversation tells it. A forget of anything the
// error quotes erases the message too.
export function buildToldError(failure: TurnFailure | null): ToldError {
  const lastError = failure?.lastError ?? null;

  return lastError === null
    ? { lastError: null, copies: [] }
    : { lastError: cutLastError(lastError.text), copies: lastError.sources };
}
