import type { GuestPage } from '@heynixie/computer-wire';
import type { AttemptContext } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import type { GuestConnection } from '../session/types.ts';
import { readControl } from '../state/read-control.ts';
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

const LINE =
  'The tab shows a CAPTCHA or human check. A person must solve it: call computer_hand_over with a reason, and a person can take over the computer to solve it.';

// Has the solver answer the page's challenge once, and reads the page that follows. While a person
// has the desktop, the tab is theirs, and the challenge with it.
export async function solveChallenge(asked: ChallengeAsk): Promise<SolvedPage> {
  const context = asked.context;
  const page = asked.page;
  const solver = asked.solver;
  const challenge = page.challenge;

  if (challenge === null) {
    return { page, note: null };
  }

  if (challenge.kind !== 'widget') {
    return { page, note: buildNote('unsupported') };
  }

  if (solver === null) {
    return { page, note: buildNote('notConfigured') };
  }

  const isTakenOver = await readIsTakenOver(context);

  if (isTakenOver) {
    return { page, note: LINE };
  }

  const ruling = await context.checkDestination({ kind: 'host', id: solver.host });

  if (ruling.kind !== 'allow') {
    return { page, note: buildNote('denied') };
  }

  const solution = await solver.solve(
    {
      family: challenge.family,
      siteKey: challenge.siteKey,
      origin: new URL(page.address).origin,
    },
    context,
  );

  if (solution.kind !== 'solved') {
    return { page, note: buildNote(solution.kind) };
  }

  const isTakenMeanwhile = await readIsTakenOver(context);

  if (isTakenMeanwhile) {
    return { page, note: LINE };
  }

  const settled = await toSettledResult(
    asked.guest.ask(
      {
        kind: 'solve',
        tab: page.tab,
        page: page.page,
        answer: solution.token,
        withPicture: page.picture !== null,
      },
      { signal: context.signal },
    ),
  );

  // The act ends as a whole when its own time is up.
  context.signal.throwIfAborted();

  if (settled.status === 'rejected' || settled.value.kind !== 'page') {
    return { page, note: buildNote('failed') };
  }

  const next = settled.value.page;

  // A second challenge isn't bought.
  return { page: next, note: next.challenge === null ? null : buildNote('failed') };
}

const REASONS = {
  notConfigured: 'No captcha solver is configured, so nixie could not answer it.',
  denied: 'A rule keeps nixie from asking its solver, so nixie could not answer it.',
  unsupported: 'This check is one the solver does not answer.',
  failed: 'The solver failed to answer it.',
  timeout: 'The solver did not answer in time.',
  balance: 'The solver answered nothing because its balance is out; top it up.',
} as const;

function buildNote(reason: keyof typeof REASONS): string {
  return `${LINE} ${REASONS[reason]}`;
}

// Whether a person has the desktop, or has asked for it. The desktop's row names who has it only once
// the act under way ended. The one hold that a desktop has stands from the moment they ask.
function readIsTakenOver(context: Pick<ChallengeAsk['context'], 'read'>): Promise<boolean> {
  return context.read(async (tx) => {
    const control = await readControl(tx);

    if (control !== null && control.held_by !== null) {
      return true;
    }

    const holds = await tx.readHolds();

    return holds.some((hold) => hold.subject.type === DESKTOP_SUBJECT_TYPE);
  });
}
