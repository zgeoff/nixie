import { expect, test } from 'bun:test';
import type { SettingFacts } from '../definition/types.ts';
import { pickThreadHolds } from './pick-thread-holds.ts';

function setupTest() {
  const facts: Pick<SettingFacts, 'tools' | 'triggers' | 'settingTools'> = {
    tools: [
      { name: 'shed_dig', operation: 'shed.dig', broughtBy: null, canRun: true },
      { name: 'diary_find', operation: 'diary.find', broughtBy: null, canRun: true },
      { name: 'manual_open', operation: 'manual.open', broughtBy: null, canRun: true },
      { name: 'orchard_prune', operation: 'orchard.prune', broughtBy: 'servers', canRun: true },
      { name: 'kiln_fire', operation: 'kiln.fire', broughtBy: null, canRun: false },
    ],
    triggers: ['mail.arrived'],
    settingTools: {
      memoryReads: ['diary.find'],
      memoryWrites: ['diary.keep'],
      skillReads: ['manual.open'],
      starterReads: [],
    },
  };

  const asked = {
    accounts: [{ type: 'mail.account', id: 'quay' }],
    places: ['host a.example'],
    skills: ['prune'],
  };

  return { pick: (withheld: readonly string[]) => pickThreadHolds(withheld, asked, facts) };
}

test('it holds a thread that lacks nothing a task may have to no limit', () => {
  const ctx = setupTest();

  expect(ctx.pick(['calls.brief'])).toBeNull();
});

test('it leaves out the tools and the triggers that the thread was not given', () => {
  const ctx = setupTest();

  expect(ctx.pick(['shed.dig', 'mail.arrived'])).toStrictEqual({
    actions: [
      { name: 'diary.find', source: 'nixie' },
      { name: 'manual.open', source: 'nixie' },
      { name: 'orchard.prune', source: 'server' },
    ],
    places: ['host a.example'],
    skills: ['prune'],
    accounts: [{ type: 'mail.account', id: 'quay' }],
    context: { persona: true, memory: true },
  });
});

test('it leaves out a tool that nixie cannot run yet, which no name tells that the thread lacks', () => {
  const ctx = setupTest();

  expect(ctx.pick(['shed.dig'])?.actions).not.toContainEqual({
    name: 'kiln.fire',
    source: 'nixie',
  });
});

test('it leaves out every tool of a server when the thread may use none of them', () => {
  const ctx = setupTest();

  expect(ctx.pick(['what servers brings'])?.actions).not.toContainEqual({
    name: 'orchard.prune',
    source: 'server',
  });
});

test('it gives no memory from a thread that cannot read it, and no skill from one that cannot read those', () => {
  const ctx = setupTest();

  expect(ctx.pick(['diary.find', 'manual.open'])).toMatchObject({
    skills: [],
    context: { persona: true, memory: false },
  });
});
