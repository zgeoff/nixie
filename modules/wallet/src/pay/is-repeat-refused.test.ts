import { expect, test } from 'bun:test';
import type { RepeatFacts } from './is-repeat-refused';
import { isRepeatRefused } from './is-repeat-refused';

test.each<{ name: string; facts: RepeatFacts; expected: boolean }>([
  {
    name: 'no unconfirmed purchase',
    facts: {
      repeatedSequence: null,
      allowedBy: { kind: 'rule', rule: 'allow-spending', revision: 1 },
      callSequence: 10,
    },
    expected: false,
  },
  {
    name: 'a rule, with the purchase unconfirmed before the call',
    facts: {
      repeatedSequence: 5,
      allowedBy: { kind: 'rule', rule: 'allow-spending', revision: 1 },
      callSequence: 10,
    },
    expected: true,
  },
  {
    name: 'a rule, with the purchase unconfirmed after the call',
    facts: {
      repeatedSequence: 12,
      allowedBy: { kind: 'rule', rule: 'allow-spending', revision: 1 },
      callSequence: 10,
    },
    expected: true,
  },
  {
    name: 'a lift',
    facts: { repeatedSequence: 5, allowedBy: { kind: 'lift' }, callSequence: 10 },
    expected: true,
  },
  {
    name: 'an approval of a call prepared after the purchase',
    facts: {
      repeatedSequence: 5,
      allowedBy: { kind: 'approval', approval: 'p-1' },
      callSequence: 10,
    },
    expected: false,
  },
  {
    name: 'an approval of a call prepared before the purchase',
    facts: {
      repeatedSequence: 12,
      allowedBy: { kind: 'approval', approval: 'p-1' },
      callSequence: 10,
    },
    expected: true,
  },
])('#isRepeatRefused answers $expected for $name', (row) => {
  expect(isRepeatRefused(row.facts)).toBe(row.expected);
});
