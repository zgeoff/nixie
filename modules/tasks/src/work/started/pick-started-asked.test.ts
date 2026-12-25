import { expect, test } from 'bun:test';
import type { SettingFacts } from '../definition/types.ts';
import type { Holdings } from './pick-held-by-both.ts';
import { pickStartedAsked } from './pick-started-asked.ts';

function setupTest() {
  const facts: SettingFacts = {
    tools: ['shed.dig', 'shed.sow', 'tasks.create'].map((operation) => ({
      name: operation.replace('.', '_'),
      operation,
      broughtBy: null,
      canRun: true,
    })),
    triggers: ['time.at'],
    models: [],
    accounts: [
      { type: 'mail.account', id: 'quay', name: 'Quay' },
      { type: 'mail.account', id: 'pier', name: 'Pier' },
    ],
    skills: { kind: 'found' },
    limits: null,
    onlyUses: [],
  };

  const holds: Holdings = {
    actions: [
      { name: 'shed.dig', source: 'nixie' },
      { name: 'tasks.create', source: 'nixie' },
    ],
    places: ['host a.example'],
    skills: ['prune'],
    accounts: [{ type: 'mail.account', id: 'quay' }],
    context: { persona: false, memory: true },
  };

  return {
    holds,
    pick: (asked: object, held = holds, isOngoing = false) =>
      pickStartedAsked(
        { asked: { startsOn: null, ...asked }, facts, isOngoing },
        held,
        (more, had) => more.filter((place) => !had.includes(place)),
      ),
  };
}

test('it hands on what the starter holds for each part that the call leaves out, but no tool that starts tasks', () => {
  const ctx = setupTest();

  expect(ctx.pick({})).toStrictEqual({
    kind: 'asked',
    asked: {
      startsOn: null,
      actions: ['shed.dig'],
      places: ['host a.example'],
      skills: ['prune'],
      accounts: undefined,
      context: { persona: false, memory: true },
    },
  });
});

test('it leaves out the tools of an ongoing task that names none', () => {
  const ctx = setupTest();

  expect(ctx.pick({}, ctx.holds, true)).toMatchObject({ asked: { actions: undefined } });
});

test('it hands on every tool there is but those that start tasks from a starter given everything', () => {
  const ctx = setupTest();

  expect(ctx.pick({}, { ...ctx.holds, actions: null })).toMatchObject({
    asked: { actions: ['shed.dig', 'shed.sow', 'time.at'] },
  });
});

test('it keeps what the call names within what the starter holds', () => {
  const ctx = setupTest();

  const picked = ctx.pick({
    actions: ['shed_dig'],
    places: [],
    skills: [],
    accounts: ['Quay'],
    context: { memory: false },
  });

  expect(picked).toMatchObject({
    asked: {
      actions: ['shed_dig'],
      places: [],
      skills: [],
      accounts: ['Quay'],
      context: { persona: false, memory: false },
    },
  });
});

test('it names each thing asked for that the starter does not hold', () => {
  const ctx = setupTest();

  const picked = ctx.pick({
    actions: ['shed_dig', 'shed_sow'],
    places: ['host a.example', 'host b.example'],
    skills: ['prune', 'graft'],
    accounts: ['Pier'],
  });

  expect(picked).toStrictEqual({
    kind: 'refused',
    refusal: {
      kind: 'wider-than-starter',
      actions: ['shed_sow'],
      places: ['host b.example'],
      skills: ['graft'],
      accounts: ['Pier'],
    },
  });
});
