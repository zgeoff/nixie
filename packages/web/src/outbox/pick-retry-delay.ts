const firstDelayMs = 2000;
const longestDelayMs = 60_000;

export function pickRetryDelay(failures: number): number {
  return Math.min(firstDelayMs * 2 ** Math.max(0, failures - 1), longestDelayMs);
}
