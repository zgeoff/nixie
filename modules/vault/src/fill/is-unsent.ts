import type { FillAttempt } from './run-fill-attempt.ts';

type FillOutcome =
  | { readonly kind: 'done'; readonly sent: FillAttempt | null }
  | { readonly kind: 'abandoned' | 'failed'; readonly mayHaveGone?: true };

// Whether a fill ended before it typed anything, so the site can't have the password.
export function isUnsent(outcome: FillOutcome): boolean {
  return outcome.kind === 'done' ? outcome.sent?.kind === 'unsent' : outcome.mayHaveGone !== true;
}
