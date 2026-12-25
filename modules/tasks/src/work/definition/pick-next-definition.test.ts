import { expect, test } from 'bun:test';
import { buildNewDefinition } from './build-new-definition.ts';
import { pickNextDefinition } from './pick-next-definition.ts';

function setupTest() {
  const facts = {
    tools: ['notes.list', 'web.fetch', 'diary.find', 'diary.keep', 'manual.open'].map(
      (operation) => ({
        name: operation.replace('.', '_'),
        operation,
        broughtBy: null,
        canRun: true,
      }),
    ),
    triggers: ['time.repeats'],
    settingTools: {
      memoryReads: ['diary.find'],
      memoryWrites: ['diary.keep'],
      skillReads: ['manual.open'],
      starterReads: [],
    },
    models: [{ name: 'heron', about: 'Quick.' }],
    accounts: [{ type: 'mail.account', id: 'account-1', name: 'harbour', connectedAtMs: 0 }],
    skills: { kind: 'found' as const },
    limits: { default: { turns: 10, dollars: null }, max: { turns: 20, dollars: null } },
    onlyUses: [],
  };

  const base = {
    ...buildNewDefinition('time.repeats'),
    actions: [{ name: 'web.fetch', source: 'nixie' as const }],
    limits: { turns: 30, dollars: null },
  };

  return { facts, base };
}

test('it keeps what a call leaves out, a limit past the most that was lowered since among it', () => {
  const ctx = setupTest();
  const next = pickNextDefinition(ctx.base, { limits: { dollars: 2 } }, ctx.facts);

  expect(next).toStrictEqual({
    kind: 'next',
    definition: { ...ctx.base, limits: { ...ctx.base.limits, dollars: 2 } },
  });
});

test('it keeps the ID of the account that a call names', () => {
  const ctx = setupTest();
  const next = pickNextDefinition(ctx.base, { accounts: ['harbour'] }, ctx.facts);

  expect(next).toMatchObject({
    definition: { accounts: [{ type: 'mail.account', id: 'account-1' }] },
  });
});

test('it gives a task no skills when nobody names any', () => {
  const ctx = setupTest();

  expect(pickNextDefinition(ctx.base, {}, ctx.facts)).toMatchObject({ definition: { skills: [] } });
});

test('it keeps a skill once that a call names twice', () => {
  const ctx = setupTest();
  const next = pickNextDefinition(ctx.base, { skills: ['prune', 'graft', 'prune'] }, ctx.facts);

  expect(next).toMatchObject({ definition: { skills: ['prune', 'graft'] } });
});

test.each([
  ['a tool that is not there', { actions: ['bell_ring'] }, 'unknown-tools'],
  ['a limit past the most', { limits: { turns: 21 } }, 'over-limit'],
  ['a model that is not marked', { model: 'stork' }, 'unknown-model'],
  ['an account that is not there', { accounts: ['quay'] }, 'unknown-accounts'],
  ['own notes with no trigger', { ownNotes: true, startsOn: null }, 'own-notes-need-a-trigger'],
])('it refuses %s', (_title, asked, kind) => {
  const ctx = setupTest();

  expect(pickNextDefinition(ctx.base, asked, ctx.facts)).toMatchObject({
    kind: 'refused',
    refusal: { kind },
  });
});

test.each(['diary_find', 'diary_keep'])(
  'it refuses %s for a task with no memory, and takes it for one with memory',
  (tool) => {
    const ctx = setupTest();

    const pick = (memory: boolean) =>
      pickNextDefinition(ctx.base, { actions: [tool], context: { memory } }, ctx.facts);

    expect([pick(false), pick(true)]).toMatchObject([
      { kind: 'refused', refusal: { kind: 'memory-tools', tools: [tool] } },
      { kind: 'next' },
    ]);
  },
);

test('it refuses the tool that reads skills, and names the field that gives it', () => {
  const ctx = setupTest();
  const next = pickNextDefinition(ctx.base, { actions: ['manual_open'] }, ctx.facts);

  expect(next).toMatchObject({
    refusal: {
      kind: 'skill-tools',
      tools: ['manual_open'],
      sentence: expect.stringContaining('name those in skills'),
    },
  });
});

test('it refuses any change while the limits cannot be read', () => {
  const ctx = setupTest();
  const next = pickNextDefinition(ctx.base, { report: 'none' }, { ...ctx.facts, limits: null });

  expect(next).toMatchObject({ kind: 'refused', refusal: { kind: 'limits-damaged' } });
});
