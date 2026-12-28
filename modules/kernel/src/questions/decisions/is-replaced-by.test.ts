import { expect, test } from 'bun:test';
import { isReplacedBy } from './is-replaced-by.ts';

test.each([
  {
    name: 'a change to a thing the card uses',
    reason: 'ruling',
    actorID: 'helper',
    cause: [],
    asker: null,
    replaced: true,
  },
  {
    name: 'an unknown send',
    reason: 'unknown-send',
    actorID: 'helper',
    cause: [],
    asker: null,
    replaced: false,
  },
  {
    name: 'the same actor in a cause that shares a subject',
    reason: 'ruling',
    actorID: 'helper',
    cause: [
      { type: 'garden.season', id: 'spring' },
      { type: 'garden.plot', id: 'p1' },
    ],
    asker: { actorID: 'helper', cause: [{ type: 'garden.season', id: 'spring' }] },
    replaced: true,
  },
  {
    name: 'another actor',
    reason: 'ruling',
    actorID: 'neighbour',
    cause: [{ type: 'garden.season', id: 'spring' }],
    asker: { actorID: 'helper', cause: [{ type: 'garden.season', id: 'spring' }] },
    replaced: false,
  },
  {
    name: 'a cause that shares no subject',
    reason: 'ruling',
    actorID: 'helper',
    cause: [{ type: 'garden.season', id: 'autumn' }],
    asker: { actorID: 'helper', cause: [{ type: 'garden.season', id: 'spring' }] },
    replaced: false,
  },
  {
    name: 'an empty cause',
    reason: 'ruling',
    actorID: 'helper',
    cause: [],
    asker: { actorID: 'helper', cause: [] },
    replaced: false,
  },
] as const)('#isReplacedBy replaces a card for $name: $replaced', (row) => {
  const candidate = {
    reason: row.reason,
    uses: [{ type: 'garden.bed', id: 'north' }],
    actorID: row.actorID,
    cause: row.cause,
  };

  const asker = row.asker === null ? null : { ...row.asker, isAdded: false };

  expect(
    isReplacedBy(candidate, { type: 'garden.bed', id: 'north' }, asker, new Set(['garden.round'])),
  ).toBe(row.replaced);
});

test('#isReplacedBy keeps a card that uses another thing', () => {
  const candidate = {
    reason: 'ruling' as const,
    uses: [{ type: 'garden.bed', id: 'south' }],
    actorID: 'helper',
    cause: [],
  };

  expect(isReplacedBy(candidate, { type: 'garden.bed', id: 'north' }, null, new Set())).toBe(false);
});
