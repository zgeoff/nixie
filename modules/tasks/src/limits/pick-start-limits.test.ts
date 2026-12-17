import { expect, test } from 'bun:test';
import { pickStartLimits } from './pick-start-limits.ts';

test.each([
  [
    'no limits asked, taking the defaults',
    undefined,
    { kind: 'limits', limits: { turns: 40, dollars: 2 } },
  ],
  [
    'a turn limit asked, with the default dollar limit',
    { turns: 10 },
    { kind: 'limits', limits: { turns: 10, dollars: 2 } },
  ],
  [
    'a dollar limit at the max',
    { dollars: 5 },
    { kind: 'limits', limits: { turns: 40, dollars: 5 } },
  ],
  ['a turn limit past the max', { turns: 101 }, { kind: 'over-limit', limit: 'turns', max: 100 }],
  [
    'a dollar limit past the max',
    { dollars: 5.01 },
    { kind: 'over-limit', limit: 'dollars', max: 5 },
  ],
] as const)('#pickStartLimits gives %s', (_name, asked, expected) => {
  expect(
    pickStartLimits(asked, {
      default: { turns: 40, dollars: 2 },
      max: { turns: 100, dollars: 5 },
      isPriced: true,
    }),
  ).toStrictEqual(expected);
});

test('#pickStartLimits takes any limit on a meter with no max', () => {
  expect(
    pickStartLimits(
      { turns: 5000 },
      {
        default: { turns: null, dollars: null },
        max: { turns: null, dollars: null },
        isPriced: true,
      },
    ),
  ).toStrictEqual({ kind: 'limits', limits: { turns: 5000, dollars: null } });
});

test('#pickStartLimits refuses a dollar limit when the model has no prices', () => {
  expect(
    pickStartLimits(
      { dollars: 1 },
      { default: { turns: 40, dollars: null }, max: { turns: 100, dollars: 5 }, isPriced: false },
    ),
  ).toStrictEqual({ kind: 'unpriced' });
});

test('#pickStartLimits refuses a default dollar limit when the model has no prices', () => {
  expect(
    pickStartLimits(undefined, {
      default: { turns: 40, dollars: 2 },
      max: { turns: 100, dollars: 5 },
      isPriced: false,
    }),
  ).toStrictEqual({ kind: 'unpriced' });
});

test('#pickStartLimits starts a turn-limited task when the model has no prices', () => {
  expect(
    pickStartLimits(
      { turns: 3 },
      {
        default: { turns: 40, dollars: null },
        max: { turns: 100, dollars: null },
        isPriced: false,
      },
    ),
  ).toStrictEqual({ kind: 'limits', limits: { turns: 3, dollars: null } });
});
