import type { RetryRule } from '../../types.ts';

const REPEATS: Readonly<Record<RetryRule['kind'], number>> = {
  never: 0,
  'with-key': 1,
  repeatable: 2,
};

// The narrower of the rule a send was queued with and the one its operation has now. The attempts it
// already made were made under the first, and the operation knows best what it allows today. A send
// that kept no rule must not repeat.
export function pickRetryRule(queuedWith: RetryRule | null, current: RetryRule): RetryRule {
  if (queuedWith === null) {
    return { kind: 'never' };
  }

  if (queuedWith.kind === 'with-key' && current.kind === 'with-key') {
    return { kind: 'with-key', windowMs: Math.min(queuedWith.windowMs, current.windowMs) };
  }

  return REPEATS[queuedWith.kind] < REPEATS[current.kind] ? queuedWith : current;
}
