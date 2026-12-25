import { expect, test } from 'bun:test';
import { buildMockWholeDefinition } from '../test-utils/build-mock-whole-definition.ts';
import { pickStillCovered } from './pick-still-covered.ts';

function setupTest() {
  return {
    pickActions: (
      had: readonly string[] | null,
      has: readonly string[] | null,
    ): readonly string[] | null =>
      pickStillCovered(
        buildMockWholeDefinition({
          actions: had?.map((name) => ({ name, source: 'nixie' as const })) ?? null,
        }),
        buildMockWholeDefinition({
          actions: has?.map((name) => ({ name, source: 'nixie' as const })) ?? null,
        }),
        () => [],
      ).actions?.map((action) => action.name) ?? null,

    // A place that names a kind alone covers each place of that kind.
    pickPlaces: (had: string[], has: string[]) =>
      pickStillCovered(
        buildMockWholeDefinition({ places: had }),
        buildMockWholeDefinition({ places: has }),
        (asked, held) =>
          asked.filter(
            (place) => !held.includes(place) && !held.includes(place.split(' ')[0] ?? ''),
          ),
      ).places,
  };
}

test.each<[string, readonly string[] | null, readonly string[] | null, readonly string[] | null]>([
  ['a tool that went', ['shed.dig', 'shed.sow'], ['shed.dig', 'yard.mow'], ['shed.dig']],
  ['the rest of an area', ['shed'], ['shed.dig'], ['shed.dig']],
  ['nothing of a tool whose area came', ['shed.dig'], ['shed'], ['shed.dig']],
  ['nothing of every tool', null, null, null],
  ['all but the list that came for every tool', null, ['shed.dig', 'tasks.create'], ['shed.dig']],
  ['what only a list names once every tool came', ['shed.dig', 'tasks.create'], null, ['shed.dig']],
])('it takes out %s', (_title, had, has, left) => {
  const ctx = setupTest();

  expect(ctx.pickActions(had, has)).toStrictEqual(left);
});

test.each([
  ['a place that went', ['mail sam', 'mail ann'], ['mail sam', 'mail bob'], ['mail sam']],
  ['the rest of a kind', ['mail'], ['mail sam'], ['mail sam']],
  ['nothing of a place whose kind came', ['mail sam'], ['mail'], ['mail sam']],
])('it takes out %s, and keeps the other places', (_title, had, has, left) => {
  const ctx = setupTest();

  expect(ctx.pickPlaces(had, has)).toStrictEqual(left);
});

test('it takes out the memory and the skills that a task lost, and keeps the limits as they were', () => {
  const covered = buildMockWholeDefinition({
    context: { persona: true, memory: true },
    skills: ['prune'],
    limits: { turns: 5, dollars: 2 },
  });

  const now = buildMockWholeDefinition({ limits: { turns: 9, dollars: 2 } });

  expect(pickStillCovered(covered, now, () => [])).toStrictEqual({
    ...covered,
    context: { persona: true, memory: false },
    skills: [],
  });
});
