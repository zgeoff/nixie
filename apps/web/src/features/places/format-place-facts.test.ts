import { expect, test } from 'bun:test';
import { formatPlaceFacts } from './format-place-facts.ts';
import { buildMockListedPlace } from './test-utils/build-mock-listed-place.ts';
import type { ListedPlace } from './types.ts';

test.each<[Partial<ListedPlace>, string]>([
  [{ kind: 'site', level: 'known', addedBy: 'you' }, 'Site · Known · Added by you'],
  [
    { kind: 'address', level: 'blocked', addedBy: 'card' },
    'Email address · Blocked · Added from a card',
  ],
  [
    { kind: 'mail-domain', level: 'known', addedBy: 'proposal' },
    'Mail domain · Known · Proposed by the assistant',
  ],
  [{ kind: 'number', level: 'yours', addedBy: null }, 'Phone number · Your own'],
])('it says the kind, the level and who added %j', (overrides, expected) => {
  expect(formatPlaceFacts(buildMockListedPlace(overrides))).toBe(expected);
});
