import type { ActionResult } from '@heynixie/kernel';
import { match } from 'ts-pattern';

type SentOutcome = Extract<ActionResult, { readonly kind: 'sent' }>['outcome'];

interface EndedAction {
  readonly kind: ActionResult['kind'];

  // The earlier question whose no stands for this action too.
  readonly earlierShortID?: string;
  readonly outcome?: SentOutcome;

  // For a stopped action: false when it was called off before it did anything.
  readonly hasBegun?: boolean;
}

// Whether an action keeps its place in its run's limits once the step has its result. One that came to
// nothing at once gives it back, and so does one the user had said no to before.
export function isPlaceKept(ended: EndedAction): boolean {
  return match(ended.kind)
    .returnType<boolean>()
    .with('invalid', 'unreachable', 'denied', 'refused', 'failed', () => false)
    .with('rejected', () => ended.earlierShortID === undefined)
    .with('sent', () => isSentPlaceKept(ended.outcome))
    .with('stopped', () => ended.hasBegun !== false)
    .with('done', 'asked', 'sending', 'withdrawn', 'expired', 'revoked', 'diverged', () => true)
    .exhaustive();
}

// An abandoned send may be one the user was asked about, so it keeps its place.
function isSentPlaceKept(outcome: SentOutcome | undefined): boolean {
  return match(outcome)
    .returnType<boolean>()
    .with({ kind: 'failed' }, (failed) => failed.mayHaveGone === true)
    .with(undefined, { kind: 'done' }, { kind: 'unknown' }, { kind: 'abandoned' }, () => true)
    .exhaustive();
}
