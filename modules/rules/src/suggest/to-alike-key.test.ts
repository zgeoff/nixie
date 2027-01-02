import { expect, test } from 'bun:test';
import type { OperationArguments } from '../types.ts';
import { toAlikeKey } from './to-alike-key.ts';
import type { KeptAnswer } from './types.ts';

function setupTest() {
  const taken: OperationArguments = {
    contentArgs: [],
    pins: { command: 'first-words' },
    argumentNames: ['command', 'tone'],
    isNamedAlone: false,
  };

  const kept: KeptAnswer = {
    operation: 'desk.mail',
    effects: ['desk.mail', 'desk.read'],
    actor: { id: 'assistant', label: 'the assistant' },
    causeTypes: ['threads.thread', 'garden.plan'],
    change: { changesData: true, undoable: false, widensAccess: false },
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: [
      { kind: 'host', id: 'shop.example' },
      { kind: 'host', id: 'post.example' },
    ],
    uses: [
      { type: 'desk.account', id: 'acc_1' },
      { type: 'desk.account', id: 'acc_2' },
    ],
    price: 2,
    args: { command: 'git status', tone: 'warm' },
  };

  return { taken, kept };
}

test.each<[string, Partial<KeptAnswer>]>([
  [
    'names the same things in another order',
    {
      effects: ['desk.read', 'desk.mail'],
      causeTypes: ['garden.plan', 'threads.thread'],
      contacts: [
        { kind: 'host', id: 'post.example' },
        { kind: 'host', id: 'shop.example' },
      ],
      uses: [
        { type: 'desk.account', id: 'acc_2' },
        { type: 'desk.account', id: 'acc_1' },
      ],
    },
  ],
  ['gives another value for a plain argument', { args: { command: 'git status', tone: 'cold' } }],
  [
    'gives other words after the first words of a command',
    { args: { command: 'git status --short', tone: 'warm' } },
  ],
  ['costs something else', { price: 3 }],
])('it gives the same key to an action that %s', (_title, changed) => {
  const ctx = setupTest();

  expect(toAlikeKey({ ...ctx.kept, ...changed }, ctx.taken)).toBe(toAlikeKey(ctx.kept, ctx.taken));
});

test.each<[string, Partial<KeptAnswer>]>([
  ['is another operation', { operation: 'desk.post' }],
  ['has another effect', { effects: ['desk.mail'] }],
  ['comes from another actor', { actor: { id: 'helper', label: 'a helper' } }],
  ['has another cause type', { causeTypes: ['threads.thread'] }],
  [
    'reaches another place that it also contacts',
    { destinations: [{ kind: 'host', id: 'post.example' }] },
  ],
  ['reaches no place', { destinations: [] }],
  ['can contact any site', { contacts: 'any' }],
  ['contacts nothing', { contacts: [] }],
  ['uses another thing', { uses: [{ type: 'desk.account', id: 'acc_1' }] }],
  ['has an unknown price', { price: null }],
  ['starts with other words', { args: { command: 'git push', tone: 'warm' } }],
])('it gives another key to an action that %s', (_title, changed) => {
  const ctx = setupTest();

  expect(toAlikeKey({ ...ctx.kept, ...changed }, ctx.taken)).not.toBe(
    toAlikeKey(ctx.kept, ctx.taken),
  );
});

test.each<[string, Partial<KeptAnswer>]>([
  ['reaches another place', { destinations: [{ kind: 'host', id: 'post.example' }] }],
  ['can contact any site', { contacts: 'any' }],
  ['uses another thing', { uses: [{ type: 'desk.account', id: 'acc_1' }] }],
  ['has an unknown price', { price: null }],
  ['starts with other words', { args: { command: 'git push', tone: 'warm' } }],
])('it gives an operation that a rule names alone the same key when it %s', (_title, changed) => {
  const ctx = setupTest();
  const taken = { ...ctx.taken, isNamedAlone: true };

  expect(toAlikeKey({ ...ctx.kept, ...changed }, taken)).toBe(toAlikeKey(ctx.kept, taken));
});

test.each<[string, Partial<KeptAnswer>]>([
  ['is another operation', { operation: 'desk.post' }],
  ['has another effect', { effects: ['desk.mail'] }],
  ['comes from another actor', { actor: { id: 'helper', label: 'a helper' } }],
  ['has another cause type', { causeTypes: ['threads.thread'] }],
])('it gives an operation that a rule names alone another key when it %s', (_title, changed) => {
  const ctx = setupTest();
  const taken = { ...ctx.taken, isNamedAlone: true };

  expect(toAlikeKey({ ...ctx.kept, ...changed }, taken)).not.toBe(toAlikeKey(ctx.kept, taken));
});
