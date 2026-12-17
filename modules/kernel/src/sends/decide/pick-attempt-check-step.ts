import { match } from 'ts-pattern';
import type { Ruling } from '../../types.ts';

export type AttemptCheckStep =
  | { readonly kind: 'attempt' }
  | { readonly kind: 'abandon' }
  | { readonly kind: 'ask' };

export interface AttemptCheckFacts {
  // when the latest question covering this send was raised: the action's own, or an attempt's
  readonly askedAtMs: number | null;
  readonly approvedAtMs: number | null;
}

// An ask lets the attempt go only when the owner approved since the latest question was raised, so
// an approval keeps covering later attempts until the policy raises a new question.
export function pickAttemptCheckStep(
  ruling: Ruling['kind'],
  facts: AttemptCheckFacts,
): AttemptCheckStep {
  return match<Ruling['kind'], AttemptCheckStep>(ruling)
    .with('allow', () => ({ kind: 'attempt' }))
    .with('deny', () => ({ kind: 'abandon' }))
    .with('ask', () =>
      facts.askedAtMs !== null &&
      facts.approvedAtMs !== null &&
      facts.approvedAtMs >= facts.askedAtMs
        ? { kind: 'attempt' }
        : { kind: 'ask' },
    )
    .exhaustive();
}
