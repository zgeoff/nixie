// A listing that failed, and when that server is asked again.
export interface ListingRetry {
  readonly failures: number;
  readonly retryAtMs: number;
  readonly error: unknown;
}

const FIRST_WAIT_MS = 60_000;
const LONGEST_WAIT_MS = 60 * 60_000;

// The wait doubles with each failure in a row.
export function buildListingRetry(
  previous: ListingRetry | undefined,
  error: unknown,
  nowMs: number,
): ListingRetry {
  const failures = (previous?.failures ?? 0) + 1;
  const waitMs = Math.min(FIRST_WAIT_MS * 2 ** (failures - 1), LONGEST_WAIT_MS);

  return { failures, retryAtMs: nowMs + waitMs, error };
}
