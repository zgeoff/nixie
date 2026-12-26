import { match } from 'ts-pattern';
import type { GoogleAccount } from './types.ts';

type AccountStanding = Pick<GoogleAccount, 'isOn' | 'state' | 'why' | 'endsAtMs'>;

const ENDING_MS = 3 * 24 * 60 * 60_000;

// How the account stands, in one line under its address. One that is off says only that, because
// nixie uses none of it.
export function formatAccountState(account: AccountStanding, nowMs: number): string {
  if (!account.isOn) {
    return 'Off: you turned it off, and nixie keeps its sign-in';
  }

  if (account.state !== 'ended' && account.endsAtMs !== null && account.endsAtMs <= nowMs) {
    return 'Its sign-in ended. Sign in again.';
  }

  const isEnding = account.endsAtMs !== null && account.endsAtMs - nowMs <= ENDING_MS;

  return match(account)
    .with({ state: 'working' }, () =>
      isEnding ? 'Works, but its sign-in ends within 3 days. Sign in again.' : 'Works',
    )
    .with({ state: 'ended' }, () => 'Google ended its sign-in. Sign in again.')
    .with(
      { state: 'failing', why: 'denied' },
      { state: 'failing', why: 'refused' },
      () => 'Failing: Google refuses to renew its sign-in. nixie keeps trying.',
    )
    .with(
      { state: 'failing', why: 'busy' },
      () => 'Failing: Google is too busy to renew its sign-in. nixie keeps trying.',
    )
    .with(
      { state: 'failing', why: 'no-answer' },
      () => "Failing: Google doesn't answer. nixie keeps trying.",
    )
    .with(
      { state: 'failing', why: 'unauthorised' },
      () => 'Failing: Google refuses its sign-in. nixie keeps trying.',
    )
    .with({ state: 'failing', why: null }, () => 'Failing. nixie keeps trying.')
    .exhaustive();
}
