import type { LockView } from '../types.ts';
import type { Lock } from './get-lock.ts';

// The lock as a page reads it. nowMs is nixie's clock, which the page's own may differ from.
export function toLockView(lock: Lock, nowMs: number): LockView {
  return {
    isLocked: lock.by !== 'open',
    lockNumber: lock.lockNumber,
    afterMinutes: lock.afterMinutes,
    locksAtMs: lock.locksAtMs,
    nowMs,
  };
}
