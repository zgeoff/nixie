import { expect, test } from 'bun:test';
import { pickSaveStep } from './pick-save-step.ts';

test.each([
  {
    name: 'rewrites the lines while no store is kept',
    facts: {
      written: [
        { feature: 'beds', lines: ['b', 'a'] },
        { feature: 'tools', lines: ['a'] },
      ],
      recorded: ['old'],
      stores: [],
      isFirst: false,
    },
    step: { kind: 'rewrite', lines: ['a', 'b'] },
  },
  {
    name: "saves every part's store first, when asked",
    facts: {
      written: [
        { feature: 'beds', lines: ['b', 'a'] },
        { feature: 'tools', lines: ['a'] },
      ],
      recorded: ['old'],
      stores: [],
      isFirst: true,
    },
    step: { kind: 'save', lines: ['a', 'b'], store: '0001', features: ['beds', 'tools'] },
  },
  {
    name: 'does nothing when every line is recorded',
    facts: {
      written: [{ feature: 'beds', lines: ['a'] }],
      recorded: ['a', 'old'],
      stores: ['0001'],
      isFirst: false,
    },
    step: { kind: 'nothing' },
  },
  {
    name: 'saves the store of each part with a new line next, and keeps the old lines',
    facts: {
      written: [
        { feature: 'beds', lines: ['c', 'a'] },
        { feature: 'tools', lines: ['a'] },
      ],
      recorded: ['a', 'b'],
      stores: ['0001', '0009'],
      isFirst: false,
    },
    step: { kind: 'save', lines: ['a', 'b', 'c'], store: '0010', features: ['beds'] },
  },
] as const)('it $name', (row) => {
  expect(pickSaveStep(row.facts)).toStrictEqual(row.step);
});
