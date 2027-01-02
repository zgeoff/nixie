import { expect, test } from 'bun:test';
import { formatPlaceFacts } from './format-place-facts.ts';
import { buildMockListedPlace } from './test-utils/build-mock-listed-place.ts';
import type { ListedPlace } from './types.ts';

test.each<[Partial<ListedPlace>, string]>([
  [{ kind: 'site', level: 'known', addedBy: 'you' }, 'Site · Added by you'],
  [{ kind: 'address', level: 'blocked', addedBy: 'card' }, 'Email address · Added from a card'],
  [
    { kind: 'mail-domain', level: 'known', addedBy: 'proposal' },
    'Mail domain · Added by the assistant',
  ],
])('it says the kind, and who added %j', (overrides, expected) => {
  expect(formatPlaceFacts(buildMockListedPlace(overrides))).toBe(expected);
});

test('it leaves out the source for your own places', () => {
  const facts = formatPlaceFacts({
    placeID: null,
    place: '+447700900123',
    kind: 'number',
    level: 'yours',
    name: null,
    addedAtMs: null,
  });

  expect(facts).toBe('Phone number');
});
