import { retryDelaysMs } from '../constants.ts';

const lastDelayMs = Math.max(...retryDelaysMs);

// When to try again after so many failures, at the longest wait once the schedule runs out.
// An attempt that only asked the user is no failure, so there can be none yet.
export function pickNextTryAt(nowMs: number, failures: number): number {
  return nowMs + (retryDelaysMs[Math.max(failures, 1) - 1] ?? lastDelayMs);
}
