import { expect, test } from 'bun:test';
import { formatAccountState } from './format-account-state.ts';
import { buildMockGoogleAccount } from './test-utils/build-mock-google-account.ts';

test.each([
  [{}, 'Works'],
  [{ endsAtMs: 259_200_001 }, 'Works'],
  [{ endsAtMs: 259_200_000 }, 'Works, but its sign-in ends within 3 days. Sign in again.'],
  [{ endsAtMs: 1 }, 'Works, but its sign-in ends within 3 days. Sign in again.'],
  [{ endsAtMs: 0 }, 'Its sign-in ended. Sign in again.'],
  [{ endsAtMs: 0, state: 'failing', why: 'refused' }, 'Its sign-in ended. Sign in again.'],
  [{ endsAtMs: 0, state: 'ended' }, 'Its sign-in ended. Sign in again.'],
  [{ endsAtMs: 1, state: 'ended' }, 'Google ended its sign-in. Sign in again.'],
  [{ state: 'ended' }, 'Google ended its sign-in. Sign in again.'],
  [
    { state: 'failing', why: 'denied' },
    'Failing: Google refuses to renew its sign-in. nixie keeps trying.',
  ],
  [
    { state: 'failing', why: 'refused' },
    'Failing: Google refuses to renew its sign-in. nixie keeps trying.',
  ],
  [
    { state: 'failing', why: 'busy' },
    'Failing: Google is too busy to renew its sign-in. nixie keeps trying.',
  ],
  [{ state: 'failing', why: 'no-answer' }, "Failing: Google doesn't answer. nixie keeps trying."],
  [
    { state: 'failing', why: 'unauthorised' },
    'Failing: Google refuses its sign-in. nixie keeps trying.',
  ],
  [{ state: 'failing', why: null }, 'Failing. nixie keeps trying.'],
  [{ isOn: false, state: 'ended' }, 'Off: you turned it off, and nixie keeps its sign-in'],
] as const)('it words an account with %p as %s', (overrides, expected) => {
  expect(formatAccountState(buildMockGoogleAccount(overrides), 0)).toBe(expected);
});
