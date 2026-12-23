import type { ModelWait, RetryWait } from './types.ts';

// What tells one wait for the model from another. The stream tells of the same wait again after a
// reconnect, as a new object, and the time of its next try stays. A wait for what the model needs
// has no time, so the object stands for it.
export function pickWaitIdentity(wait: RetryWait | null): number | ModelWait | null {
  return wait !== null && 'nextAtMs' in wait ? wait.nextAtMs : wait;
}
