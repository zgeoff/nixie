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
      destinationsText: 'email gardener@example.test\n\nweb seeds.example.test',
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
            { kind: 'email', id: 'gardener@example.test' },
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
  ['an empty operation', { operation: ' ' }, 'Name the operation the action runs.'],
  ['input that is a list', { inputText: '[1]' }, "The action's input must be a JSON object."],
  ['input that is not JSON', { inputText: '{bed' }, "The action's input must be a JSON object."],
  [
    'a destination with no ID',
    { destinationsText: 'email' },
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
      ...change,
    }),
  ).toStrictEqual({ kind: 'invalid', message });
});
