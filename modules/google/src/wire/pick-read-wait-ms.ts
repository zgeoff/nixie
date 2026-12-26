// A wait after the first failure and after the second, so a read goes out three times at most.
const WAITS_MS = [1000, 2000];

// How long the tries of one read take together, while whoever asked waits.
const BUDGET_MS = 15_000;

export interface FailedRead {
  // How often it went out.
  readonly tries: number;
  readonly elapsedMs: number;

  // How long Google asks to wait, or null when it names no time.
  readonly retryAfterMs: number | null;
}

// How long to wait before a read that failed goes out again, or null when it is over for now.
export function pickReadWaitMs(failed: FailedRead): number | null {
  const waitMs = WAITS_MS[failed.tries - 1];

  if (waitMs === undefined) {
    return null;
  }

  const askedMs = failed.retryAfterMs ?? waitMs;

  return askedMs < BUDGET_MS - failed.elapsedMs ? askedMs : null;
}
