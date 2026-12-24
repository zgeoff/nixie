import { expect, test } from 'bun:test';
import { collectNamedUses } from './collect-named-uses.ts';

test.each([
  [
    'leaves out a thing that comes and goes',
    [
      { type: 'desk.account', id: 'acc_1' },
      { type: 'desk.line', id: 'lin_1' },
    ],
    [{ type: 'desk.account', id: 'acc_1' }],
  ],
  [
    'keeps the things when every one comes and goes',
    [{ type: 'desk.line', id: 'lin_1' }],
    [{ type: 'desk.line', id: 'lin_1' }],
  ],
  ['gives none for an action that uses nothing', [], []],
])('it %s', (_case, uses, expected) => {
  expect(collectNamedUses(uses, ['desk.line'])).toStrictEqual(expected);
});
