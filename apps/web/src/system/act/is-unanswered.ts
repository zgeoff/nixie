import { readErrorStatus } from '@heynixie/contract';

// Whether a call ended with no word of what nixie did: nothing came back, or a 408, a 429 or a 5xx.
// The same press can then go again under its ID.
export function isUnanswered(error: unknown): boolean {
  const status = readErrorStatus(error);

  return status === undefined || status >= 500 || status === 408 || status === 429;
}
