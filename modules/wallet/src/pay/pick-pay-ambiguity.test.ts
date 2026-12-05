import { expect, test } from 'bun:test';
import { pickPayAmbiguity } from './pick-pay-ambiguity';

test.each([
  { bankCheck: 'none', hasCardField: false, expected: null },
  { bankCheck: 'passed', hasCardField: false, expected: null },
  { bankCheck: 'timeout', hasCardField: false, expected: expect.stringContaining('bank’s check') },
  { bankCheck: 'passed', hasCardField: true, expected: expect.stringContaining('asks for a card') },
] as const)('#pickPayAmbiguity reads $bankCheck with a card field $hasCardField', (row) => {
  expect(
    pickPayAmbiguity({ bankCheck: row.bankCheck, hasCardField: row.hasCardField }),
  ).toStrictEqual(row.expected);
});
