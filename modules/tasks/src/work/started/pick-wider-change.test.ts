import { expect, test } from 'bun:test';
import type { SettingFacts } from '../definition/types.ts';
import type { WholeDefinition } from '../state/stored-definition.ts';
import { buildMockWholeDefinition } from '../test-utils/build-mock-whole-definition.ts';
import { pickWiderChange } from './pick-wider-change.ts';

function setupTest() {
  const facts: Pick<SettingFacts, 'tools' | 'triggers' | 'settingTools'> = {
    tools: ['shed.dig', 'shed.sow', 'diary.find', 'manual.open'].map((operation) => ({
      name: operation.replace('.', '_'),
      operation,
      broughtBy: null,
      canRun: true,
    })),
    triggers: ['mail.arrived'],
    settingTools: {
      memoryReads: ['diary.find'],
      memoryWrites: [],
      skillReads: ['manual.open'],
      starterReads: [],
    },
  };

  const before = buildMockWholeDefinition({
    actions: [{ name: 'shed.dig', source: 'nixie' }],
    context: { persona: false, memory: false },
    skills: [],
  });

  return {
    before,
    facts,
    pick: (after: Partial<WholeDefinition>, withheld: readonly string[]) =>
      pickWiderChange(before, { ...before, ...after }, withheld, facts),
  };
}

test('it lets a thread that lacks nothing give a task more', () => {
  const ctx = setupTest();

  expect(ctx.pick({ actions: null }, [])).toBeNull();
});

test('it names the tools and the triggers a change adds that the thread was not given', () => {
  const ctx = setupTest();
  const wider = ctx.pick({ actions: null }, ['shed.dig', 'shed.sow', 'mail.arrived']);

  expect(wider).toStrictEqual({
    actions: ['shed_sow', 'mail.arrived'],
    skills: [],
    context: [],
  });
});

test('it names a tool a change adds that nixie cannot run yet, for a thread that was given few', () => {
  const ctx = setupTest();
  const kiln = { name: 'kiln_fire', operation: 'kiln.fire', broughtBy: null, canRun: false };

  const wider = pickWiderChange(
    ctx.before,
    { ...ctx.before, actions: [{ name: 'kiln.fire', source: 'nixie' }] },
    ['shed.sow'],
    { ...ctx.facts, tools: [...ctx.facts.tools, kiln] },
  );

  expect(wider).toStrictEqual({ actions: ['kiln_fire'], skills: [], context: [] });
});

test('it leaves a task what it had, though the thread was not given that', () => {
  const ctx = setupTest();

  expect(ctx.pick({ model: 'pebble' }, ['shed.dig'])).toBeNull();
});

test('it names the memory a change turns on for a thread that cannot read it', () => {
  const ctx = setupTest();
  const wider = ctx.pick({ context: { persona: false, memory: true } }, ['diary.find']);

  expect(wider).toStrictEqual({ actions: ['diary_find'], skills: [], context: ['memory'] });
});

test('it names the memory a change turns on for a task that has no tools', () => {
  const ctx = setupTest();

  const wider = pickWiderChange(
    { ...ctx.before, actions: [] },
    { ...ctx.before, actions: [], context: { persona: false, memory: true } },
    ['diary.find'],
    ctx.facts,
  );

  expect(wider).toStrictEqual({ actions: [], skills: [], context: ['memory'] });
});

test('it leaves a task the memory it had, though the thread cannot read it', () => {
  const ctx = setupTest();
  const before = { ...ctx.before, context: { persona: false, memory: true } };
  const wider = pickWiderChange(before, { ...before, model: 'pebble' }, ['diary.find'], ctx.facts);

  expect(wider).toBeNull();
});

test('it names a skill that a thread which cannot read skills would add', () => {
  const ctx = setupTest();

  expect(ctx.pick({ skills: ['prune'] }, ['manual.open'])).toMatchObject({ skills: ['prune'] });
});
