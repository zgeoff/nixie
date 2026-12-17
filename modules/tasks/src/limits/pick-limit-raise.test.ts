import { expect, test } from 'bun:test';
import { pickLimitRaise } from './pick-limit-raise.ts';

test.each([
  ['a higher turn limit', { turns: 20 }, { kind: 'raised', limits: { turns: 20, dollars: 1 } }],
  ['a higher dollar limit', { dollars: 3 }, { kind: 'raised', limits: { turns: 10, dollars: 3 } }],
  [
    'both limits higher',
    { turns: 11, dollars: 1.5 },
    { kind: 'raised', limits: { turns: 11, dollars: 1.5 } },
  ],
  ['the same limits', { turns: 10 }, { kind: 'not-raised' }],
  ['nothing asked', {}, { kind: 'not-raised' }],
  [
    'a lower turn limit beside a higher dollar limit',
    { turns: 9, dollars: 3 },
    { kind: 'not-raised' },
  ],
  ['a turn limit past the max', { turns: 101 }, { kind: 'over-limit', limit: 'turns', max: 100 }],
  ['a dollar limit past the max', { dollars: 6 }, { kind: 'over-limit', limit: 'dollars', max: 5 }],
] as const)('#pickLimitRaise gives a limited run %s', (_name, asked, expected) => {
  expect(
    pickLimitRaise(
      { state: 'limited', limits: { turns: 10, dollars: 1 }, max: { turns: 100, dollars: 5 } },
      asked,
    ),
  ).toStrictEqual(expected);
});

test('#pickLimitRaise refuses to set a limit on a meter that had none', () => {
  expect(
    pickLimitRaise(
      { state: 'limited', limits: { turns: 10, dollars: null }, max: { turns: 100, dollars: 5 } },
      { dollars: 2 },
    ),
  ).toStrictEqual({ kind: 'not-raised' });
});

test.each(['running', 'idle', 'done', 'stopped'] as const)(
  '#pickLimitRaise refuses a task that is %s',
  (state) => {
    expect(
      pickLimitRaise(
        { state, limits: { turns: 10, dollars: 1 }, max: { turns: 100, dollars: 5 } },
        { turns: 20 },
      ),
    ).toStrictEqual({ kind: 'not-held' });
  },
);

test('#pickLimitRaise refuses an unknown task', () => {
  expect(
    pickLimitRaise(
      { state: null, limits: { turns: null, dollars: null }, max: { turns: 100, dollars: 5 } },
      { turns: 20 },
    ),
  ).toStrictEqual({ kind: 'not-found' });
});
