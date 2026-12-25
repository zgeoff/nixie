import { match } from 'ts-pattern';
import type { GoogleAnswer } from './types.ts';

// Whether Google ended nixie's sign-in to an account that you forgot, and what is left for you to do.
export function describeGoogleAnswer(answer: GoogleAnswer): string {
  return match(answer)
    .with('confirmed', () => 'Google ended its sign-in.')
    .with('waiting', () => "Google hasn't answered yet. nixie keeps asking it to end the sign-in.")
    .with(
      'refused',
      () =>
        "Google refused to end its sign-in. End it on the page for third-party access in that account's Google settings.",
    )
    .with(
      'unknown',
      () =>
        "nixie couldn't tell whether Google ended its sign-in. Check the page for third-party access in that account's Google settings.",
    )
    .with('never-asked', () => 'nixie never asked Google to end its sign-in.')
    .exhaustive();
}
