import { retryDelaysMs } from '../constants.ts';

const lastDelayMs = Math.max(...retryDelaysMs);

// When to try again after so many failures, at the longest wait once the schedule runs out.
export function pickNextTryAt(nowMs: number, failures: number): number {
  return nowMs + (retryDelaysMs[failures - 1] ?? lastDelayMs);
}
