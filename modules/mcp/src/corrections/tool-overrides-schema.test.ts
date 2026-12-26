import { expect, test } from 'bun:test';
import { toolOverridesSchema } from './tool-overrides-schema.ts';

test('it reads every field of a correction', () => {
  const corrections = toolOverridesSchema.parse({
    'garden.order-seeds': {
      changes_data: true,
      undoable: true,
      destinations: { email: 'address' },
      amount: 'total',
      content: ['note'],
      repeat_key: 'requestID',
    },
  });

  expect(corrections).toStrictEqual({
    'garden.order-seeds': {
      changesData: true,
      isUndoable: true,
      destinations: { email: 'address' },
      amount: 'total',
      content: ['note'],
      repeatKey: 'requestID',
      check: null,
    },
  });
});

test.each([
  ['changes things', true, false],
  ['only reads', false, true],
])(
  'it needs only whether the tool changes data, and takes one that %s for undoable or not',
  (_name, changesData, isUndoable) => {
    const corrections = toolOverridesSchema.parse({
      'garden.water': { changes_data: changesData },
    });

    expect(corrections).toStrictEqual({
      'garden.water': {
        changesData,
        isUndoable,
        destinations: {},
        amount: null,
        content: null,
        repeatKey: null,
        check: null,
      },
    });
  },
);

test.each([
  ['no word on whether the tool changes data', 'garden.water', { undoable: true }],
  ['a field that nixie does not know', 'garden.water', { changes_data: true, effects: ['send'] }],
  ['a tool with no server', 'water', { changes_data: true }],
  [
    'a recipient with no kind of place',
    'garden.water',
    { changes_data: true, destinations: { email: null } },
  ],
  [
    'both ways to settle a lost call',
    'garden.water',
    { changes_data: true, repeat_key: 'id', check: 'garden.read-log' },
  ],
  [
    'a repeat key that is a recipient too',
    'garden.water',
    { changes_data: true, repeat_key: 'id', destinations: { id: 'address' } },
  ],
  [
    'a repeat key that is the amount too',
    'garden.water',
    { changes_data: true, repeat_key: 'id', amount: 'id' },
  ],
  [
    'a repeat key that is content too',
    'garden.water',
    { changes_data: true, repeat_key: 'id', content: ['id'] },
  ],
])('it refuses %s', (_name, tool, override) => {
  expect(toolOverridesSchema.safeParse({ [tool]: override }).success).toBe(false);
});
