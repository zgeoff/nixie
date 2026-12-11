import { expect, expectTypeOf, test } from 'bun:test';
import type { LogRecord } from '../types';
import { recordSchema } from './record-schema';

test('it gives a record no worker field', () => {
  expectTypeOf<LogRecord>().not.toHaveProperty('worker');
});

test('it keeps the mark of a kept reply and the scope of an invalidation', () => {
  const result = recordSchema.safeParse({
    invalidation: { scope: 'transcript' },
    kind: 'model.reply',
    message: { isKept: true, text: 'The beans go in the east bed.' },
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    sequence: 9,
    thread: 'conversation',
  });

  expect(result).toStrictEqual({
    success: true,
    data: {
      invalidation: { scope: 'transcript' },
      kind: 'model.reply',
      message: { isKept: true, text: 'The beans go in the east bed.' },
      recordedAt: new Date('2026-10-10T12:00:01Z'),
      sequence: 9,
      thread: 'conversation',
    },
  });
});

test('it accepts a reply and a record with no kept mark and no invalidation', () => {
  const result = recordSchema.safeParse({
    kind: 'model.reply',
    message: { text: 'The beans go in the east bed.' },
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    sequence: 9,
    thread: 'conversation',
  });

  expect(result).toStrictEqual({
    success: true,
    data: {
      kind: 'model.reply',
      message: { text: 'The beans go in the east bed.' },
      recordedAt: new Date('2026-10-10T12:00:01Z'),
      sequence: 9,
      thread: 'conversation',
    },
  });
});

test('it rejects a reply whose kept mark is false', () => {
  const result = recordSchema.safeParse({
    kind: 'model.reply',
    message: { isKept: false, text: 'The beans go in the east bed.' },
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    sequence: 9,
    thread: 'conversation',
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['message', 'isKept'] });
});

test('it rejects an invalidation with a scope outside task_end and transcript', () => {
  const result = recordSchema.safeParse({
    invalidation: { scope: 'conversation' },
    kind: 'model.session_invalidated',
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    sequence: 9,
    thread: 'conversation',
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['invalidation', 'scope'] });
});
