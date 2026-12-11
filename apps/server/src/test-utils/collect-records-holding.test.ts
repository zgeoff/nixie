import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { collectRecordsHolding } from './collect-records-holding';

test.each([
  {
    name: 'the text in its payload',
    record: { kind: 'model.message', payload: { note: 'key nixie-test-5f1c in a header' } },
    expected: ['model.message'],
  },
  {
    name: 'the text in a readable erasable field',
    record: {
      kind: 'model.reply',
      erasable: { status: 'readable' as const, fields: { text: 'The key is nixie-test-5f1c.' } },
    },
    expected: ['model.reply'],
  },
  {
    name: 'other text in both',
    record: {
      kind: 'model.reply',
      payload: { isKept: true },
      erasable: { status: 'readable' as const, fields: { text: 'High tide is at 06:42.' } },
    },
    expected: [],
  },
  {
    name: 'erasable fields the read could not decrypt',
    record: { kind: 'model.reply', erasable: { status: 'unreadable' as const } },
    expected: [],
  },
])('it lists the kind of each record that holds the text, for a record with $name', (row) => {
  const records = [buildMockLogRecord(row.record)];

  expect(collectRecordsHolding(records, 'nixie-test-5f1c')).toStrictEqual(row.expected);
});
