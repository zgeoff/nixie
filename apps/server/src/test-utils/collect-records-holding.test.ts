import { expect, test } from 'bun:test';
import type { RecordAttachments } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { collectRecordsHolding } from './collect-records-holding';

test.each([
  {
    name: 'the text in its payload',
    record: { kind: 'model.message', payload: { note: 'key nixie-test-5f1c in a header' } },
    attachments: { status: 'none' },
    expected: ['model.message'],
  },
  {
    name: 'the text in its thread',
    record: { kind: 'owner_message', thread: 'thread-nixie-test-5f1c' },
    attachments: { status: 'none' },
    expected: ['owner_message'],
  },
  {
    name: 'the text in a readable erasable field',
    record: {
      kind: 'model.reply',
      erasable: { status: 'readable' as const, fields: { text: 'The key is nixie-test-5f1c.' } },
    },
    attachments: { status: 'none' },
    expected: ['model.reply'],
  },
  {
    name: 'the text in an attachment',
    record: { kind: 'owner_message' },
    attachments: {
      status: 'readable',
      attachments: [new TextEncoder().encode('header: nixie-test-5f1c')],
    },
    expected: ['owner_message'],
  },
  {
    name: 'the text base64-encoded at the start of a payload value',
    record: {
      kind: 'model.message',
      payload: { blob: Buffer.from('nixie-test-5f1c and more').toString('base64') },
    },
    attachments: { status: 'none' },
    expected: ['model.message'],
  },
  {
    name: 'the text base64-encoded one byte into a payload value',
    record: {
      kind: 'model.message',
      payload: { blob: Buffer.from('=nixie-test-5f1c and more').toString('base64') },
    },
    attachments: { status: 'none' },
    expected: ['model.message'],
  },
  {
    name: 'the text base64-encoded two bytes into an erasable field',
    record: {
      kind: 'model.reply',
      erasable: {
        status: 'readable' as const,
        fields: { blob: Buffer.from('k=nixie-test-5f1c').toString('base64') },
      },
    },
    attachments: { status: 'none' },
    expected: ['model.reply'],
  },
  {
    name: 'other text everywhere',
    record: {
      kind: 'model.reply',
      payload: { isKept: true },
      erasable: { status: 'readable' as const, fields: { text: 'High tide is at 06:42.' } },
    },
    attachments: {
      status: 'readable',
      attachments: [new TextEncoder().encode('High tide is at 06:42.')],
    },
    expected: [],
  },
] satisfies readonly {
  name: string;
  record: Parameters<typeof buildMockLogRecord>[0];
  attachments: RecordAttachments;
  expected: readonly string[];
}[])('it lists the kind of each record that holds the text, for a record with $name', (row) => {
  const records = [{ ...buildMockLogRecord(row.record), attachments: row.attachments }];

  expect(collectRecordsHolding(records, 'nixie-test-5f1c')).toStrictEqual(row.expected);
});

test.each([
  {
    name: 'erasable fields',
    record: { kind: 'model.reply', erasable: { status: 'unreadable' as const } },
    attachments: { status: 'none' },
  },
  {
    name: 'attachments',
    record: { kind: 'owner_message' },
    attachments: { status: 'unreadable' },
  },
] satisfies readonly {
  name: string;
  record: Parameters<typeof buildMockLogRecord>[0];
  attachments: RecordAttachments;
}[])('it fails a record whose $name the read could not decrypt', (row) => {
  const records = [{ ...buildMockLogRecord(row.record), attachments: row.attachments }];

  expect(() => collectRecordsHolding(records, 'nixie-test-5f1c')).toThrow('could not decrypt');
});
