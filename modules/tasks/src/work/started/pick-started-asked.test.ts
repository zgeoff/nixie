import { expect, test } from 'bun:test';
import type { SettingFacts } from '../definition/types.ts';
import type { Holdings } from './pick-held-by-both.ts';
import { pickHeldByBoth } from './pick-held-by-both.ts';
import { pickStartedAsked } from './pick-started-asked.ts';

function setupTest() {
  const facts: SettingFacts = {
    tools: [
      'shed.dig',
      'shed.sow',
      'diary.find',
      'diary.keep',
      'manual.open',
      'names.list',
      'tasks.create',
      'tasks.stop',
    ].map((operation) => ({
      name: operation.replace('.', '_'),
      operation,
      broughtBy: null,
      canRun: true,
    })),
    triggers: ['mail.arrived'],
    settingTools: {
      memoryReads: ['diary.find'],
      memoryWrites: ['diary.keep'],
      skillReads: ['manual.open'],
      starterReads: ['names.list'],
    },
    models: [],
    accounts: [
      { type: 'mail.account', id: 'quay', name: 'Quay', connectedAtMs: 0 },
      { type: 'mail.account', id: 'pier', name: 'Pier', connectedAtMs: 0 },
    ],
    skills: { kind: 'found' },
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
    pick: (asked: object, held = holds) =>
      pickStartedAsked({ asked: { startsOn: null, ...asked }, facts }, held, (more, had) =>
        more.filter((place) => !had.includes(place)),
      ),
  };
}

test('it refuses to pass on tasks.stop after the starter loses its explicit list', () => {
  const ctx = setupTest();

  const began: Holdings = {
    ...ctx.holds,
    actions: [
      { name: 'tasks.create', source: 'nixie' },
      { name: 'tasks.stop', source: 'nixie' },
    ],
  };

  const held = pickHeldByBoth(began, { ...began, actions: null }, () => []);
  const picked = ctx.pick({ actions: ['tasks_stop'] }, held);

  expect(picked).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'wider-than-starter', actions: ['tasks_stop'] },
  });
});

test.each([
  ['host', 'host a.example'],
  ['host a.example', 'host'],
])('it lets a child use the shared host after a change from %s to %s', (before, after) => {
  const ctx = setupTest();

  const held = pickHeldByBoth(
    { ...ctx.holds, places: [before] },
    { ...ctx.holds, places: [after] },
    (asked, had) => asked.filter((place) => !had.includes('host') && !had.includes(place)),
  );

  const picked = ctx.pick({ places: ['host a.example'] }, held);

  expect(picked).toStrictEqual({
    kind: 'asked',
    asked: {
      startsOn: null,
      actions: ['shed.dig', 'diary.find'],
      places: ['host a.example'],
      context: { persona: false, memory: true },
    },
  });
});

test('it hands on the tools, places and context of the starter where the call names none, but no skill and no tool that starts tasks', () => {
  const ctx = setupTest();

  expect(ctx.pick({})).toStrictEqual({
    kind: 'asked',
    asked: {
      startsOn: null,
      actions: ['shed.dig', 'diary.find'],
      places: ['host a.example'],
      context: { persona: false, memory: true },
    },
  });
});

test('it hands on every tool there is but those a list has to name from a starter given everything', () => {
  const ctx = setupTest();

  expect(ctx.pick({}, { ...ctx.holds, actions: null })).toMatchObject({
    asked: { actions: ['shed.dig', 'shed.sow', 'diary.find', 'diary.keep', 'mail.arrived'] },
  });
});

test('it hands on no tool of the memory to a task without memory', () => {
  const ctx = setupTest();
  const picked = ctx.pick({ context: { memory: false } }, { ...ctx.holds, actions: null });

  expect(picked).toMatchObject({
    asked: {
      actions: ['shed.dig', 'shed.sow', 'mail.arrived'],
      context: { persona: false, memory: false },
    },
  });
});

test('it keeps what the call names within what the starter holds', () => {
  const ctx = setupTest();

  const picked = ctx.pick({
    actions: ['shed_dig', 'diary_find'],
    places: [],
    skills: ['prune'],
    accounts: ['Quay'],
    context: { memory: true },
  });

  expect(picked).toMatchObject({
    asked: {
      actions: ['shed_dig', 'diary_find'],
      places: [],
      skills: ['prune'],
      accounts: ['Quay'],
      context: { persona: false, memory: true },
    },
  });
});

test('it names each thing asked for that the starter does not hold, and the skills it can give', () => {
  const ctx = setupTest();

  const picked = ctx.pick({
    actions: ['shed_dig', 'shed_sow', 'diary_keep', 'mail.arrived'],
    places: ['host a.example', 'host b.example'],
    skills: ['prune', 'graft'],
    accounts: ['Pier'],
    context: { persona: true },
  });

  expect(picked).toStrictEqual({
    kind: 'refused',
    refusal: {
      kind: 'wider-than-starter',
      actions: ['shed_sow', 'diary_keep', 'mail.arrived'],
      places: ['host b.example'],
      skills: ['graft'],
      accounts: ['Pier'],
      context: ['persona'],
      heldSkills: ['prune'],
    },
  });
});

test('it refuses memory that a call asks for by name and the starter lacks', () => {
  const ctx = setupTest();

  const picked = ctx.pick(
    { context: { memory: true } },
    { ...ctx.holds, context: { persona: true, memory: false } },
  );

  expect(picked).toMatchObject({ kind: 'refused', refusal: { context: ['memory'] } });
});

test('it refuses a tool that acts on other tasks from a starter whose list does not name it', () => {
  const ctx = setupTest();
  const picked = ctx.pick({ actions: ['tasks_create'] }, { ...ctx.holds, actions: null });

  expect(picked).toMatchObject({ kind: 'refused', refusal: { actions: ['tasks_create'] } });
});
