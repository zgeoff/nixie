import { expect, test } from 'bun:test';
import { formatProviderLine } from './format-provider-line.ts';

type Provider = Parameters<typeof formatProviderLine>[0];

test.each<[Provider, string | null]>([
  [
    { name: 'Orchard plan', state: 'connected', connect: 'code', account: 'plus' },
    'Orchard plan (plus): signed in',
  ],
  [
    { name: 'Orchard plan', state: 'ended', connect: 'code', account: null },
    'Orchard plan: needs a new sign-in',
  ],
  [{ name: 'Meadow', state: 'connected', connect: 'paste', account: null }, 'Meadow: connected'],
  [{ name: 'Home', state: 'connected', connect: 'none', account: null }, 'Home: connected'],
  [
    { name: 'Meadow', state: 'key-refused', connect: 'paste', account: null },
    'Meadow: refused its key',
  ],
  [{ name: 'Meadow', state: 'not-connected', connect: 'paste', account: null }, null],
])('it words the provider %j', (provider, line) => {
  expect(formatProviderLine(provider)).toBe(line);
});
