import { expect, test } from 'bun:test';
import { buildMockDefinition } from '../test-utils/build-mock-definition.ts';
import { pickHeldByBoth } from './pick-held-by-both.ts';

test('it holds only what the run began with and the task still has', () => {
  const dig = { name: 'shed.dig', source: 'nixie' as const };
  const sow = { name: 'shed.sow', source: 'nixie' as const };
  const quay = { type: 'mail.account', id: 'quay' };
  const pier = { type: 'mail.account', id: 'pier' };

  const held = pickHeldByBoth(
    buildMockDefinition({
      actions: [dig, sow],
      places: ['host a.example', 'host b.example'],
      skills: ['prune', 'graft'],
      accounts: [quay, pier],
      context: { persona: true, memory: true },
    }),
    buildMockDefinition({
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

test('it holds the list of one side when the other had every tool', () => {
  const sow = { name: 'shed.sow', source: 'nixie' as const };

  const held = pickHeldByBoth(
    buildMockDefinition({ actions: null }),
    buildMockDefinition({ actions: [sow] }),
    () => [],
  );

  expect(held.actions).toStrictEqual([sow]);
});
