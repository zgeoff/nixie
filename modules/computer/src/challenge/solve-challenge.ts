import type { GuestPage } from '@heynixie/computer-wire';
import type { AttemptContext } from '@heynixie/kernel';
import type { GuestConnection } from '../session/types.ts';
import type { ComputerScope } from '../types.ts';
import type { ChallengeSolver } from './types.ts';

export interface ChallengeAsk {
  readonly solver: ChallengeSolver | null;
  readonly context: AttemptContext<ComputerScope>;
  readonly guest: Pick<GuestConnection, 'ask'>;
  readonly page: GuestPage;
}

export interface SolvedPage {
  readonly page: GuestPage;

  // What to do about the challenge that still stands, or null when the page has none.
  readonly note: string | null;
}

const NOTES = {
  person: 'The page wants a person. Ask for one with computer_hand_over, or say so in your report.',
  refused:
    'The page wants a person, and your rules keep nixie from asking its solver. Ask for a person with computer_hand_over, or say so in your report.',
  failed:
    "The page wants a person, and nixie's solver found no answer. Ask for a person with computer_hand_over, or say so in your report.",
} as const;

// Has the solver answer the page's challenge once, and reads the page that follows.
export async function solveChallenge(asked: ChallengeAsk): Promise<SolvedPage> {
  const context = asked.context;
  const page = asked.page;
  const solver = asked.solver;
  const challenge = page.challenge;

  if (challenge === null) {
    return { page, note: null };
  }

  if (solver === null || challenge.kind !== 'widget') {
    return { page, note: NOTES.person };
  }

  const ruling = await context.checkDestination({ kind: 'host', id: solver.host });

  if (ruling.kind !== 'allow') {
    return { page, note: NOTES.refused };
  }

  const answer = await solver.solve(
    {
      family: challenge.family,
      siteKey: challenge.siteKey,
      origin: new URL(page.address).origin,
    },
    context,
  );

  if (answer === null) {
    return { page, note: NOTES.failed };
  }

  const reply = await asked.guest.ask(
    { kind: 'solve', tab: page.tab, page: page.page, answer, withPicture: page.picture !== null },
    { signal: context.signal },
  );

  if (reply.kind !== 'page') {
    return { page, note: NOTES.failed };
  }

  // A second challenge isn't bought.
  return { page: reply.page, note: reply.page.challenge === null ? null : NOTES.failed };
}
