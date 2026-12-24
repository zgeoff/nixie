import type { AttemptContext } from '@heynixie/kernel';

// A widget on a page that asks for proof of a person.
export interface Challenge {
  // the kind of widget
  readonly family: string;
  readonly siteKey: string;

  // of the page, never its whole address
  readonly origin: string;
}

// Answers challenges through one outside service. Null when it can't, and a person then has to.
export interface ChallengeSolver {
  readonly host: string;
  readonly solve: (
    challenge: Challenge,
    context: Pick<AttemptContext, 'network' | 'signal'>,
  ) => Promise<string | null>;
}
