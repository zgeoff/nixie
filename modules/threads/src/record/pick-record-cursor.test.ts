import { expect, test } from 'bun:test';
import { pickRecordCursor } from './pick-record-cursor.ts';

test.each([
  ['no cursor', undefined, { kind: 'none' }],
  ['a place in time order', '42', { kind: 'page', seq: 42 }],
  ['a found message', '300000_42', { kind: 'found', place: { rank: 300_000, seq: 42 } }],
  ['a place in a message', 'm20000', { kind: 'message', start: 20_000 }],
] as const)('it reads %s', (_name, after, expected) => {
  expect(pickRecordCursor(after)).toStrictEqual(expected);
});
