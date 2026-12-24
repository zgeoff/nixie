import { expect, test } from 'bun:test';
import { formatProviderState } from './format-provider-state.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';

test.each([
  [{ state: 'not-connected' }, 'Not connected'],
  [
    { state: 'connected', fingerprint: '3f9a11c2', lastDay: '2027-09-01' },
    'Connected · key 3f9a11c2 · works until 2027-09-01',
  ],
  [
    { state: 'ended', connect: 'code', account: 'fern@example.com, plan plus' },
    'The sign-in ended · fern@example.com, plan plus',
  ],
  [
    { state: 'key-refused', fingerprint: '3f9a11c2' },
    'The provider refused the key · key 3f9a11c2',
  ],
  [{ state: 'connected', cap: 'billing' }, 'Connected · No credit left'],
  [{ state: 'connected', cap: 'quota' }, 'Connected · Your plan is used up'],
  [{ state: 'connected', connect: 'none' }, 'Set up in the settings of this nixie'],
] as const)('it says how %j stands', (standing, line) => {
  expect(formatProviderState(buildMockProvider(standing))).toBe(line);
});
