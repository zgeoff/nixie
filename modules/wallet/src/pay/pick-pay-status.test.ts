import { expect, test } from 'bun:test';
import { pickPayStatus } from './pick-pay-status';

test.each([
  { bankCheck: 'none', hasCardField: false, expected: { status: 'paid' } },
  { bankCheck: 'passed', hasCardField: false, expected: { status: 'paid' } },
  {
    bankCheck: 'timeout',
    hasCardField: false,
    expected: { status: 'unknown', reason: 'bank_check_timeout' },
  },
  {
    bankCheck: 'passed',
    hasCardField: true,
    expected: { status: 'unknown', reason: 'bank_check_unclear' },
  },
  {
    bankCheck: 'none',
    hasCardField: true,
    expected: { status: 'unknown', reason: 'bank_check_unclear' },
  },
] as const)('#pickPayStatus reads $bankCheck with a card field $hasCardField', (row) => {
  expect(pickPayStatus({ bankCheck: row.bankCheck, hasCardField: row.hasCardField })).toStrictEqual(
    row.expected,
  );
});
