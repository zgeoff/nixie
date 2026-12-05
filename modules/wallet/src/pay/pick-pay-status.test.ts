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
  const status = pickPayStatus({
    bankCheck: row.bankCheck,
    hasCardField: row.hasCardField,
    origin: 'https://shop.example',
    page: { url: 'https://shop.example/thanks' },
  });

  expect(status).toStrictEqual(row.expected);
});

test.each([
  { title: 'a payment frame origin', url: 'https://payments.example/authenticate' },
  { title: 'a receipt origin', url: 'https://receipts.example/thank-you' },
])('#pickPayStatus reads a page that ends on $title as unclear', (row) => {
  const status = pickPayStatus({
    bankCheck: 'none',
    hasCardField: false,
    origin: 'https://shop.example',
    page: { url: row.url },
  });

  expect(status).toStrictEqual({ status: 'unknown', reason: 'bank_check_unclear' });
});
