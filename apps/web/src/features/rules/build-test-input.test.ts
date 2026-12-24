import { expect, test } from 'bun:test';
import { buildTestInput } from './build-test-input.ts';

test('it tests a draft that replaces a rule in force against the action the owner described', () => {
  expect(
    buildTestInput({ name: 'water the ferns', ruling: 'allow' }, 'u3', {
      operation: ' garden.water ',
      actorID: 'actor-assistant',
      inputText: '{"bed":"ferns"}',
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinationsText: 'address gardener@example.test\n\nweb seeds.example.test',
      priceText: '',
      usesText: '',
      effectsText: '',
      contactsText: '',
      causeText: '',
    }),
  ).toStrictEqual({
    kind: 'ready',
    input: {
      draft: { rule: 'u3', body: { name: 'water the ferns', ruling: 'allow' } },
      action: {
        operation: 'garden.water',
        actorID: 'actor-assistant',
        input: { bed: 'ferns' },
        impact: {
          changesData: true,
          undoable: false,
          widensAccess: false,
          destinations: [
            { kind: 'address', id: 'gardener@example.test' },
            { kind: 'web', id: 'seeds.example.test' },
          ],
        },
      },
    },
  });
});

test('it tests a new draft beside the rules in force, with no input and no destinations', () => {
  expect(
    buildTestInput({ name: 'ask before pruning', ruling: 'ask' }, null, {
      operation: 'garden.prune',
      actorID: 'actor-assistant',
      inputText: '',
      changesData: false,
      undoable: true,
      widensAccess: false,
      destinationsText: '',
      priceText: '',
      usesText: '',
      effectsText: '',
      contactsText: '',
      causeText: '',
    }),
  ).toStrictEqual({
    kind: 'ready',
    input: {
      draft: { body: { name: 'ask before pruning', ruling: 'ask' } },
      action: {
        operation: 'garden.prune',
        actorID: 'actor-assistant',
        input: {},
        impact: { changesData: false, undoable: true, widensAccess: false, destinations: [] },
      },
    },
  });
});

test.each([
  ['a price in dollars', { priceText: ' 12.5 ' }, { price: 12.5 }],
  ['no rate as a price nixie has no rate for', { priceText: 'No rate' }, { price: null }],
  [
    'each thing the action uses',
    { usesText: 'skills.skill skl_ab12\n\nnotebook.note nte_cd34' },
    {
      uses: [
        { type: 'skills.skill', id: 'skl_ab12' },
        { type: 'notebook.note', id: 'nte_cd34' },
      ],
    },
  ],
])('it tests an action with %s', (_case, change, impact) => {
  expect(
    buildTestInput({ name: 'buy seeds', ruling: 'allow' }, null, {
      operation: 'wallet.pay',
      actorID: 'actor-assistant',
      inputText: '',
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinationsText: '',
      priceText: '',
      usesText: '',
      effectsText: '',
      contactsText: '',
      causeText: '',
      ...change,
    }),
  ).toStrictEqual({
    kind: 'ready',
    input: {
      draft: { body: { name: 'buy seeds', ruling: 'allow' } },
      action: {
        operation: 'wallet.pay',
        actorID: 'actor-assistant',
        input: {},
        impact: {
          changesData: true,
          undoable: false,
          widensAccess: false,
          destinations: [],
          ...impact,
        },
      },
    },
  });
});

test('it tests an action with one effect of several, the sites it contacts and what it is part of', () => {
  const built = buildTestInput({ name: 'buy seeds', ruling: 'allow' }, null, {
    operation: 'wallet.pay',
    actorID: 'actor-assistant',
    inputText: '',
    changesData: true,
    undoable: false,
    widensAccess: false,
    destinationsText: '',
    priceText: '',
    usesText: '',
    effectsText: 'wallet.pay\nwallet.save-card',
    contactsText: 'https://seeds.example.test',
    causeText: 'tasks.task tsk_4k2p',
  });

  expect(built).toMatchObject({
    input: {
      action: {
        cause: [{ type: 'tasks.task', id: 'tsk_4k2p' }],
        impact: {
          effects: ['wallet.pay', 'wallet.save-card'],
          contacts: ['https://seeds.example.test'],
        },
      },
    },
  });
});

test.each<[string, string, { readonly contacts?: 'any' }]>([
  ['any site at all', 'Any', { contacts: 'any' }],
  ['no site', ' \n', {}],
])('it tests an action that contacts %s', (_case, contactsText, impact) => {
  const built = buildTestInput({ name: 'buy seeds', ruling: 'allow' }, null, {
    operation: 'wallet.pay',
    actorID: 'actor-assistant',
    inputText: '',
    changesData: true,
    undoable: false,
    widensAccess: false,
    destinationsText: '',
    priceText: '',
    usesText: '',
    effectsText: '',
    contactsText,
    causeText: '',
  });

  expect(built).toStrictEqual({
    kind: 'ready',
    input: {
      draft: { body: { name: 'buy seeds', ruling: 'allow' } },
      action: {
        operation: 'wallet.pay',
        actorID: 'actor-assistant',
        input: {},
        impact: {
          changesData: true,
          undoable: false,
          widensAccess: false,
          destinations: [],
          ...impact,
        },
      },
    },
  });
});

test.each([
  ['an empty operation', { operation: ' ' }, 'Name the operation the action runs.'],
  [
    'a price that is not a number',
    { priceText: 'cheap' },
    'Write the price as a number of dollars, or no rate.',
  ],
  [
    'a use with no short ID',
    { usesText: 'skills.skill' },
    'Write each thing the action uses as its type, a space, then its short ID.',
  ],
  [
    'a cause with no short ID',
    { causeText: 'tasks.task' },
    'Write each thing the action is part of as its type, a space, then its short ID.',
  ],
  ['input that is a list', { inputText: '[1]' }, "The action's input must be a JSON object."],
  ['input that is not JSON', { inputText: '{bed' }, "The action's input must be a JSON object."],
  [
    'a destination with no ID',
    { destinationsText: 'address' },
    'Write each destination as its kind, a space, then its ID.',
  ],
])('it refuses %s', (_case, change, message) => {
  expect(
    buildTestInput({ name: 'water the ferns', ruling: 'allow' }, null, {
      operation: 'garden.water',
      actorID: 'actor-assistant',
      inputText: '',
      changesData: false,
      undoable: true,
      widensAccess: false,
      destinationsText: '',
      priceText: '',
      usesText: '',
      effectsText: '',
      contactsText: '',
      causeText: '',
      ...change,
    }),
  ).toStrictEqual({ kind: 'invalid', message });
});
