import { expect, test } from 'bun:test';
import { parseMessageRow } from './parse-message-row.ts';

test('it returns a message row whose columns have their declared types', () => {
  expect(
    parseMessageRow({
      message_id: 'm-1',
      at_ms: 5,
      author_kind: 'actor',
      author: 'a-1',
      text: null,
    }),
  ).toStrictEqual({ message_id: 'm-1', at_ms: 5, author_kind: 'actor', author: 'a-1', text: null });
});

test('it throws on a row whose text column is not text or null', () => {
  expect(() =>
    parseMessageRow({ message_id: 'm-1', at_ms: 5, author_kind: 'actor', author: 'a-1', text: 7 }),
  ).toThrow();
});
