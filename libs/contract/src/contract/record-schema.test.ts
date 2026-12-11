import { expect, expectTypeOf, test } from 'bun:test';
import type { LogRecord } from '../types';
import { recordSchema } from './record-schema';

function setupTest() {
  return { parseRecord: (record: unknown) => recordSchema.parse(record) };
}

test('it gives a record no worker field', () => {
  expectTypeOf<LogRecord>().not.toHaveProperty('worker');
});

test('it keeps the mark of a kept reply and the scope of an invalidation', () => {
  const ctx = setupTest();

  const record: LogRecord = {
    invalidation: { scope: 'transcript' },
    kind: 'model.reply',
    message: { isKept: true, text: 'The beans go in the east bed.' },
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    sequence: 9,
    thread: 'conversation',
  };

  expect(ctx.parseRecord(record)).toStrictEqual(record);
});

test('it accepts a reply and a record with no kept mark and no invalidation', () => {
  const ctx = setupTest();

  const record = {
    kind: 'model.reply',
    message: { text: 'The beans go in the east bed.' },
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    sequence: 9,
    thread: 'conversation',
  };

  expect(ctx.parseRecord(record)).toStrictEqual(record);
});
