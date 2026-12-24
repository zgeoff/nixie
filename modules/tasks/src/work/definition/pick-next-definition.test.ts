import { expect, test } from 'bun:test';
import { buildNewDefinition } from './build-new-definition.ts';
import { pickNextDefinition } from './pick-next-definition.ts';

function setupTest() {
  const facts = {
    tools: [
      { name: 'notes_list', operation: 'notes.list', broughtBy: null, canRun: true },
      { name: 'web_fetch', operation: 'web.fetch', broughtBy: null, canRun: true },
    ],
    triggers: ['time.repeats'],
    models: [{ name: 'heron', about: 'Quick.', asksFirst: false }],
    accounts: [{ type: 'mail.account', id: 'account-1', name: 'harbour' }],
    skills: { kind: 'found' as const },
    limits: { default: { turns: 10, dollars: null }, max: { turns: 20, dollars: null } },
    onlyUses: [],
  };

  const base = {
    ...buildNewDefinition('time.repeats'),
    actions: [{ name: 'web.fetch', source: 'nixie' as const }],
    limits: { turns: 30, dollars: null, uses: { 'web.fetch': 3 } },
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

test('it drops the cap on a tool that the task no longer gets', () => {
  const ctx = setupTest();
  const next = pickNextDefinition(ctx.base, { actions: ['notes_list'] }, ctx.facts);

  expect(next).toMatchObject({
    definition: { actions: [{ name: 'notes.list' }], limits: { uses: {} } },
  });
});

test('it keeps a cap through another change while its tool is away', () => {
  const ctx = setupTest();
  const next = pickNextDefinition(ctx.base, { report: 'none' }, { ...ctx.facts, tools: [] });

  expect(next).toMatchObject({ definition: { limits: { uses: { 'web.fetch': 3 } } } });
});

test('it keeps the ID of the account that a call names', () => {
  const ctx = setupTest();
  const next = pickNextDefinition(ctx.base, { accounts: ['harbour'] }, ctx.facts);

  expect(next).toMatchObject({
    definition: { accounts: [{ type: 'mail.account', id: 'account-1' }] },
  });
});

test.each([
  ['a tool that is not there', { actions: ['bell_ring'] }, 'unknown-tools'],
  ['a limit past the most', { limits: { turns: 21 } }, 'over-limit'],
  ['a cap on a tool it does not get', { limits: { uses: { notes_list: 1 } } }, 'unknown-uses'],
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

test('it refuses any change while the limits cannot be read', () => {
  const ctx = setupTest();
  const next = pickNextDefinition(ctx.base, { report: 'none' }, { ...ctx.facts, limits: null });

  expect(next).toMatchObject({ kind: 'refused', refusal: { kind: 'limits-damaged' } });
});
