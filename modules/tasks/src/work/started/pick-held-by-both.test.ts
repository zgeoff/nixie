import { expect, test } from 'bun:test';
import { buildMockWholeDefinition } from '../test-utils/build-mock-whole-definition.ts';
import { pickHeldByBoth } from './pick-held-by-both.ts';

test('it holds only what the run began with and the task still has', () => {
  const dig = { name: 'shed.dig', source: 'nixie' as const };
  const sow = { name: 'shed.sow', source: 'nixie' as const };
  const quay = { type: 'mail.account', id: 'quay' };
  const pier = { type: 'mail.account', id: 'pier' };

  const held = pickHeldByBoth(
    buildMockWholeDefinition({
      actions: [dig, sow],
      places: ['host a.example', 'host b.example'],
      skills: ['prune', 'graft'],
      accounts: [quay, pier],
      context: { persona: true, memory: true },
    }),
    buildMockWholeDefinition({
      actions: [sow],
      places: ['host b.example', 'host c.example'],
      skills: ['graft', 'water'],
      accounts: [quay],
      context: { persona: false, memory: true },
    }),
    (asked, had) => asked.filter((place) => !had.includes(place)),
  );

  expect(held).toStrictEqual({
    actions: [sow],
    places: ['host b.example'],
    skills: ['graft'],
    accounts: [quay],
    context: { persona: false, memory: true },
  });
});

test.each<[string[] | null, string[] | null]>([
  [null, ['shed.sow', 'tasks.create', 'tasks.stop']],
  [['shed.sow', 'tasks.create', 'tasks.stop'], null],
  [['shed'], ['shed.sow']],
  [['shed.sow'], ['shed']],
])('it holds only shed.sow when actions change from %j to %j', (before, after) => {
  const held = pickHeldByBoth(
    buildMockWholeDefinition({
      actions: before?.map((name) => ({ name, source: 'nixie' as const })) ?? null,
    }),
    buildMockWholeDefinition({
      actions: after?.map((name) => ({ name, source: 'nixie' as const })) ?? null,
    }),
    () => [],
  );

  expect(held.actions).toStrictEqual([{ name: 'shed.sow', source: 'nixie' }]);
});

test.each([
  ['host', 'host a.example'],
  ['host a.example', 'host'],
])('it holds only the narrower place when places change from %s to %s', (before, after) => {
  const held = pickHeldByBoth(
    buildMockWholeDefinition({ places: [before] }),
    buildMockWholeDefinition({ places: [after] }),
    (asked, had) => asked.filter((place) => !had.includes('host') && !had.includes(place)),
  );

  expect(held.places).toStrictEqual(['host a.example']);
});
