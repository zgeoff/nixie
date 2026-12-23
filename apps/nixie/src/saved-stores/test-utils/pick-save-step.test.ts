import { expect, test } from 'bun:test';
import { pickSaveStep } from './pick-save-step.ts';

test.each([
  {
    name: 'rewrites the lines while no store is kept',
    facts: { written: ['b', 'a'], recorded: ['old'], stores: [], isFirst: false },
    step: { kind: 'rewrite', lines: ['a', 'b'] },
  },
  {
    name: 'saves the first store when asked',
    facts: { written: ['b', 'a'], recorded: ['old'], stores: [], isFirst: true },
    step: { kind: 'save', lines: ['a', 'b'], store: '0001' },
  },
  {
    name: 'does nothing when every line is recorded',
    facts: { written: ['a'], recorded: ['a', 'old'], stores: ['0001'], isFirst: false },
    step: { kind: 'nothing' },
  },
  {
    name: 'saves the next store, and keeps the old lines, for a new line',
    facts: { written: ['c', 'a'], recorded: ['a', 'b'], stores: ['0001', '0009'], isFirst: false },
    step: { kind: 'save', lines: ['a', 'b', 'c'], store: '0010' },
  },
] as const)('it $name', (row) => {
  expect(pickSaveStep(row.facts)).toStrictEqual(row.step);
});
