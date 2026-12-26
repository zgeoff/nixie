import { expect, test } from 'bun:test';
import { pickSaveStep } from './pick-save-step.ts';

test.each([
  {
    name: 'rewrites the lines while no store is kept',
    facts: {
      written: [
        { name: 'beds', lines: ['b', 'a'] },
        { name: 'tools', lines: ['a'] },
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
        { name: 'beds', lines: ['b', 'a'] },
        { name: 'tools', lines: ['a'] },
      ],
      recorded: ['old'],
      stores: [],
      isFirst: true,
    },
    step: { kind: 'save', lines: ['a', 'b'], store: '0001', parts: ['beds', 'tools'] },
  },
  {
    name: 'does nothing when every line is recorded',
    facts: {
      written: [{ name: 'beds', lines: ['a'] }],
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
        { name: 'beds', lines: ['c', 'a'] },
        { name: 'tools', lines: ['a'] },
      ],
      recorded: ['a', 'b'],
      stores: ['0001', '0009'],
      isFirst: false,
    },
    step: { kind: 'save', lines: ['a', 'b', 'c'], store: '0010', parts: ['beds'] },
  },
] as const)('it $name', (row) => {
  expect(pickSaveStep(row.facts)).toStrictEqual(row.step);
});
