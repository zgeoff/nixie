// How often a server failed its listing in a row, why it did last, and when it is asked again.
export interface ListingRetry {
  readonly failures: number;
  readonly error: unknown;
  readonly retryAtMs: number;
}

// The failure in a row that makes a server unhealthy.
export const UNHEALTHY_AFTER = 3;
const FIRST_WAIT_MS = 60_000;
const LONGEST_WAIT_MS = 60 * 60_000;

// The wait doubles with each failure in a row.
export function buildListingRetry(
  previous: ListingRetry | null,
  error: unknown,
  nowMs: number,
): ListingRetry {
  const failures = (previous?.failures ?? 0) + 1;
  const waitMs = Math.min(FIRST_WAIT_MS * 2 ** (failures - 1), LONGEST_WAIT_MS);

  return { failures, error, retryAtMs: nowMs + waitMs };
}
