import { match } from 'ts-pattern';
import type { AccountState, FailingReason } from '../types.ts';

interface BreakFacts {
  readonly state: AccountState;
  readonly why: FailingReason | null;
}

// Each time as the reader sees it: words, or milliseconds that nothing has worded.
interface BreakTimes {
  readonly since: string | number | null;
  readonly lastWorked: string | number | null;
}

// Why an account doesn't work, since when, and when it last did.
export function renderBreak(facts: BreakFacts, times: BreakTimes): string {
  const worked =
    times.lastWorked === null
      ? 'nixie has no record of when it last worked.'
      : `It last worked at ${String(times.lastWorked)}.`;

  return `${renderReason(facts)} It broke at ${String(times.since)}. ${worked}`;
}

function renderReason(facts: BreakFacts): string {
  if (facts.state === 'ended') {
    return 'Google ended its sign-in, so only a new sign-in helps.';
  }

  const reason = match(facts.why)
    .with('denied', 'refused', () => 'Google refuses to renew its sign-in')
    .with('busy', () => 'Google is too busy to renew its sign-in')
    .with('no-answer', () => "Google doesn't answer when nixie renews its sign-in")
    .with('unauthorised', () => 'Google refuses its sign-in, though it still renews')
    .with(null, () => "nixie can't renew its sign-in")
    .exhaustive();

  return `${reason}, and nixie keeps trying.`;
}
