import { expect, test } from 'bun:test';
import { parseMessageRow } from './parse-message-row.ts';

test('it returns a message row whose columns have their declared types', () => {
  expect(
    parseMessageRow({
      message_id: 'm-1',
      event_id: 'e-1',
      seq: 4,
      at_ms: 5,
      author_kind: 'actor',
      author: 'a-1',
      forgotten: 1,
      context_id: 'porch',
    }),
  ).toStrictEqual({
    message_id: 'm-1',
    event_id: 'e-1',
    seq: 4,
    at_ms: 5,
    author_kind: 'actor',
    author: 'a-1',
    forgotten: true,
    context_id: 'porch',
  });
});

test('it reads a message with no context as null', () => {
  expect(
    parseMessageRow({
      message_id: 'm-1',
      event_id: 'e-1',
      seq: 4,
      at_ms: 5,
      author_kind: 'actor',
      author: 'a-1',
      forgotten: 0,
      context_id: null,
    }).context_id,
  ).toBeNull();
});

test('it throws on a row whose forgotten column is neither 0 nor 1', () => {
  expect(() =>
    parseMessageRow({
      message_id: 'm-1',
      event_id: 'e-1',
      seq: 4,
      at_ms: 5,
      author_kind: 'actor',
      author: 'a-1',
      forgotten: 2,
      context_id: null,
    }),
  ).toThrow();
});
