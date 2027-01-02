import { expect, test } from 'bun:test';
import { formatProviderState } from './format-provider-state.ts';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';

test.each([
  [{ state: 'not-connected' }, 'Not connected'],
  [
    { state: 'connected', fingerprint: '3f9a11c2', lastDay: '2027-09-01' },
    'Connected · key 3f9a11c2 · works until 2027-09-01',
  ],
  [
    { state: 'ended', account: 'fern@example.com, plan plus' },
    'The sign-in ended · fern@example.com, plan plus',
  ],
  [
    { state: 'key-refused', fingerprint: '3f9a11c2' },
    'The provider refused the key · key 3f9a11c2',
  ],
] as const)('it says how %j stands', (standing, line) => {
  expect(
    formatProviderState({
      ...buildMockConnection({ fingerprint: null }),
      ...standing,
    }),
  ).toBe(line);
});
