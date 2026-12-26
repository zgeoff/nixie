import { expect, test } from 'bun:test';
import { buildMockGoogleAccount } from './build-mock-google-account.ts';

test('it builds an account that works, with the fields a test names in place of its own', () => {
  expect(buildMockGoogleAccount({ isOn: false })).toStrictEqual({
    accountID: 'account-1',
    shortID: 'gac_4k2p',
    address: 'sam@garden.example',
    isOn: false,
    state: 'working',
    why: null,
    brokenSinceMs: null,
    lastWorkedAtMs: 1_800_000_000_000,
    endsAtMs: null,
    permissions: {
      gmail: 'granted',
      calendar: 'granted',
      'calendar-list': 'granted',
      drive: 'granted',
    },
  });
});
