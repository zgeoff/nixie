import type { CopiesKept } from './types.ts';

export function isKeepingCopies(kept: CopiesKept, nowMs: number): boolean {
  return kept === 'always' || (kept !== null && nowMs < kept.untilMs);
}
