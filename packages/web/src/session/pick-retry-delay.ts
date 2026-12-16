// The wait before the next try at a call that failed while nixie stopped or was out of reach:
// it doubles from one second, up to thirty.
export function pickRetryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 30_000);
}
