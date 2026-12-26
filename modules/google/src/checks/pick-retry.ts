import type { AccountRetry } from '../accounts/types.ts';
import type { Account } from '../types.ts';

const FIRST_WAIT_MS = 60_000;
const LONGEST_WAIT_MS = 60 * 60_000;

interface FailedTry {
  readonly nowMs: number;

  // How long Google asks to wait, or null when it names no time.
  readonly retryAfterMs: number | null;
}

// When to try an account again: a minute after the first failure, then twice as long each time, up to an
// hour, or as long as Google asks when that is longer. A new sign-in starts afresh.
export function pickRetry(
  earlier: AccountRetry | undefined,
  account: Pick<Account, 'signedInSeq'>,
  failed: FailedTry,
): AccountRetry {
  const tries = earlier?.signedInSeq === account.signedInSeq ? earlier.tries + 1 : 1;
  const waitMs = Math.min(FIRST_WAIT_MS * 2 ** (tries - 1), LONGEST_WAIT_MS);

  return {
    signedInSeq: account.signedInSeq,
    tries,
    retryAtMs: failed.nowMs + Math.max(waitMs, failed.retryAfterMs ?? 0),
  };
}
