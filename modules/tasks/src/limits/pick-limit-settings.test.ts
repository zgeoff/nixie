import { expect, test } from 'bun:test';
import { pickLimitSettings } from './pick-limit-settings.ts';
import type { LimitChange, PickedLimitSettings } from './pick-limit-settings.ts';

interface LimitCase {
  readonly change: LimitChange;
  readonly expected: PickedLimitSettings;
}

test.each<[string, LimitCase]>([
  [
    'keeps each meter a change leaves out',
    {
      change: { default: { turns: 10 } },
      expected: {
        kind: 'limits',
        limits: { default: { turns: 10, dollars: 2 }, max: { turns: 100, dollars: 5 } },
      },
    },
  ],
  [
    'clears a meter a change sets to null',
    {
      change: { max: { dollars: null } },
      expected: {
        kind: 'limits',
        limits: { default: { turns: 40, dollars: 2 }, max: { turns: 100, dollars: null } },
      },
    },
  ],
  [
    'refuses a default above the max it keeps',
    {
      change: { default: { turns: 101 } },
      expected: { kind: 'over-max', limit: 'turns', max: 100 },
    },
  ],
  [
    'refuses a max lowered below the default it keeps',
    {
      change: { max: { dollars: 1 } },
      expected: { kind: 'over-max', limit: 'dollars', max: 1 },
    },
  ],
  [
    'passes a default with no max',
    {
      change: { default: { turns: 1000 }, max: { turns: null } },
      expected: {
        kind: 'limits',
        limits: { default: { turns: 1000, dollars: 2 }, max: { turns: null, dollars: 5 } },
      },
    },
  ],
])('it %s', (_title, row) => {
  expect(
    pickLimitSettings(
      { default: { turns: 40, dollars: 2 }, max: { turns: 100, dollars: 5 } },
      row.change,
    ),
  ).toStrictEqual(row.expected);
});
