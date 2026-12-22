import { retryDelaysMs } from '../constants.ts';

const lastDelayMs = Math.max(...retryDelaysMs);

// When to ask a policy that broke again. A fault never ends the send, so after the schedule runs out
// it is asked at the longest delay for as long as it breaks.
export function pickFaultRetryAt(nowMs: number, faults: number): number {
  return nowMs + (retryDelaysMs[faults - 1] ?? lastDelayMs);
}
