import type { AttemptContext } from '@heynixie/kernel';

// A widget on a page that asks for proof of a person.
export interface Challenge {
  // the kind of widget
  readonly family: string;
  readonly siteKey: string;

  // of the page, never its whole address
  readonly origin: string;
}

// What came of a challenge. unsupported: the service doesn't answer the kind. balance: what was paid
// into the service ahead is used up.
export type Solution =
  | { readonly kind: 'solved'; readonly token: string }
  | { readonly kind: 'balance' | 'failed' | 'timeout' | 'unsupported' };

// How long a solve may take, on top of the act that found the challenge.
export const SOLVE_LIMIT_MS = 60_000;

// Answers challenges through one outside service, each within the limit.
export interface ChallengeSolver {
  readonly host: string;
  readonly solve: (
    challenge: Challenge,
    context: Pick<AttemptContext, 'network' | 'signal'>,
  ) => Promise<Solution>;
}
