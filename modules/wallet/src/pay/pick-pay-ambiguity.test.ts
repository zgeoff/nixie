import { expect, test } from 'bun:test';
import { pickPayAmbiguity } from './pick-pay-ambiguity';

test.each([
  { bankCheck: 'none', hasCardField: false, expected: null },
  { bankCheck: 'passed', hasCardField: false, expected: null },
  { bankCheck: 'timeout', hasCardField: false, expected: expect.stringContaining('bank’s check') },
  { bankCheck: 'passed', hasCardField: true, expected: expect.stringContaining('asks for a card') },
] as const)('#pickPayAmbiguity reads $bankCheck with a card field $hasCardField', (row) => {
  const ambiguity = pickPayAmbiguity({
    bankCheck: row.bankCheck,
    hasCardField: row.hasCardField,
    origin: 'https://shop.example',
    page: { url: 'https://shop.example/thanks' },
  });

  expect(ambiguity).toStrictEqual(row.expected);
});

test('#pickPayAmbiguity says a page that left the shop may still hold a bank check', () => {
  const ambiguity = pickPayAmbiguity({
    bankCheck: 'none',
    hasCardField: false,
    origin: 'https://shop.example',
    page: { url: 'https://payments.example/authenticate' },
  });

  expect(ambiguity).toStrictEqual(expect.stringContaining('left the shop'));
});
