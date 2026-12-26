import type { GoogleAccount } from '../types.ts';

// An account that works and holds every permission, as google.list-accounts answers it.
export function buildMockGoogleAccount(overrides: Partial<GoogleAccount> = {}): GoogleAccount {
  return {
    accountID: 'account-1',
    shortID: 'gac_4k2p',
    address: 'sam@garden.example',
    isOn: true,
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
    ...overrides,
  };
}
