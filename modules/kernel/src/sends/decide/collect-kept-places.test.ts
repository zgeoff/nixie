import { expect, test } from 'bun:test';
import { collectKeptPlaces } from './collect-kept-places.ts';
import type { PlaceRecord } from './collect-kept-places.ts';

function setupTest() {
  // Every place here is a public one.
  const within = null;
  const contact = (origin: string) => ({ origin, within });

  const rule = (
    origins: readonly string[] | 'any' | null,
    over: { isFound?: boolean; isAllowed?: boolean } = {},
  ): PlaceRecord => ({
    kind: 'ruled',
    isAllowed: true,
    isFound: false,
    contacts:
      origins === null || origins === 'any' ? origins : origins.map((origin) => contact(origin)),
    ...over,
  });

  return { contact, rule, started: { kind: 'started' } satisfies PlaceRecord };
}

test('it keeps the places of the ruling before each attempt, and none of a ruling no attempt followed', () => {
  const ctx = setupTest();

  const kept = collectKeptPlaces(
    [
      ctx.rule(['https://north.example']),
      ctx.started,
      ctx.rule(['https://south.example']),
      ctx.started,
      ctx.rule(['https://east.example']),
    ],
    false,
  );

  expect(kept).toStrictEqual([
    ctx.contact('https://north.example'),
    ctx.contact('https://south.example'),
  ]);
});

test('it keeps a place that an attempt found only when the rules allowed it', () => {
  const ctx = setupTest();

  const kept = collectKeptPlaces(
    [
      ctx.rule(['https://north.example']),
      ctx.started,
      ctx.rule(['https://south.example'], { isFound: true }),
      ctx.rule(['https://east.example'], { isFound: true, isAllowed: false }),
    ],
    false,
  );

  expect(kept).toStrictEqual([
    ctx.contact('https://north.example'),
    ctx.contact('https://south.example'),
  ]);
});

test('it keeps the places of the latest ruling for a restored send with no recorded attempt', () => {
  const ctx = setupTest();

  expect(collectKeptPlaces([ctx.rule(['https://north.example'])], true)).toStrictEqual([
    ctx.contact('https://north.example'),
  ]);
});

test('it keeps no place for an attempt that could contact any site', () => {
  const ctx = setupTest();

  expect(collectKeptPlaces([ctx.rule('any'), ctx.started], false)).toStrictEqual([]);
});

test('it keeps no place of a ruling that an older nixie wrote with no list', () => {
  const ctx = setupTest();

  expect(collectKeptPlaces([ctx.rule(null), ctx.started], false)).toStrictEqual([]);
});

test('it keeps no place that a restored send still waited for the user to approve', () => {
  const ctx = setupTest();

  const kept = collectKeptPlaces(
    [
      ctx.rule(['https://north.example']),
      ctx.started,
      ctx.rule(['https://south.example']),
      { kind: 'held' },
    ],
    true,
  );

  expect(kept).toStrictEqual([ctx.contact('https://north.example')]);
});

test('it keeps the place the user approved for a restored send, and not the one it asked about before', () => {
  const ctx = setupTest();

  const kept = collectKeptPlaces(
    [
      ctx.rule(['https://north.example']),
      { kind: 'held' },
      { kind: 'approved', contacts: [ctx.contact('https://south.example')] },
    ],
    true,
  );

  expect(kept).toStrictEqual([ctx.contact('https://south.example')]);
});
