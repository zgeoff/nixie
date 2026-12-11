import { expect, test } from 'bun:test';
import { sentSpanSchema, spanSchema } from './span-schema';

test.each(['typed', 'pasted', 'dropped'] as const)(
  'it parses a sent span of source %s as sent',
  (source) => {
    expect(sentSpanSchema.parse({ start: 0, end: 4, source })).toStrictEqual({
      start: 0,
      end: 4,
      source,
    });
  },
);

test('it reads the unknown source of an older client as typed', () => {
  expect(sentSpanSchema.parse({ start: 0, end: 4, source: 'unknown' })).toStrictEqual({
    start: 0,
    end: 4,
    source: 'typed',
  });
});

test('it refuses a sent span that claims to be dictated', () => {
  expect(sentSpanSchema.safeParse({ start: 0, end: 4, source: 'dictated' }).success).toBe(false);
});

test('it still reads the unknown source of a stored record', () => {
  expect(spanSchema.parse({ start: 0, end: 4, source: 'unknown' }).source).toBe('unknown');
});
