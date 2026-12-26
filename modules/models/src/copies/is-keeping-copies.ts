import { P, match } from 'ts-pattern';
import type { CopiesKept } from './types.ts';

// startsOn is what counts until the user first turns copies on or off.
export function isKeepingCopies(kept: CopiesKept, startsOn: boolean, nowMs: number): boolean {
  return match(kept)
    .with(null, () => startsOn)
    .with('always', () => true)
    .with('off', () => false)
    .with({ untilMs: P.number }, (until) => nowMs < until.untilMs)
    .exhaustive();
}
