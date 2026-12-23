import { expect, test } from 'bun:test';
import type { Receipt } from '../types.ts';
import { parseReceipt } from './parse-receipt.ts';

test.each<Receipt>([
  { format: 1, set: 41, outcome: 'published', publish: 7 },
  { format: 1, set: 41, outcome: 'failed', failure: 'the storage is full' },
])('it reads a receipt of $outcome', (receipt) => {
  expect(parseReceipt(JSON.stringify(receipt))).toStrictEqual(receipt);
});

test.each([
  ['cut short', '{"format":1,"set":41,"outcome":"pub'],
  ['of another format', '{"format":2,"set":41,"outcome":"published","publish":7}'],
  ['of an outcome it does not know', '{"format":1,"set":41,"outcome":"skipped"}'],
])('it reads nothing from a receipt %s', (_name, text) => {
  expect(parseReceipt(text)).toBeNull();
});
