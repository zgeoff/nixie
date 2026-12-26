import type { SharedLock } from './parse-shared-lock.ts';

// What two tabs know together of one session's lock. The higher number is the newer lock. Under one
// number a lock stays, and the later deadline came from the later input.
export function pickNewerLock(first: SharedLock, second: SharedLock): SharedLock {
  if (first.lockNumber !== second.lockNumber) {
    return first.lockNumber > second.lockNumber ? first : second;
  }

  return {
    ...first,
    isLocked: first.isLocked || second.isLocked,
    deadlineAtMs: pickLater(first.deadlineAtMs, second.deadlineAtMs),
  };
}

function pickLater(first: number | null, second: number | null): number | null {
  return first === null || second === null ? (first ?? second) : Math.max(first, second);
}
