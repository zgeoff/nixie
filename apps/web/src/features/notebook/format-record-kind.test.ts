import { expect, test } from 'bun:test';
import { formatRecordKind } from './format-record-kind.ts';

test.each([
  ['notebook.note', 'a note'],
  ['threads.message', 'a message'],
  ['threads.thread', 'a conversation'],
  ['files.file', 'a file'],
  ['kernel.action', 'a tool use'],
  ['memory.item', 'a memory'],
  ['garden.bed', 'a record'],
  ['constructor', 'a record'],
])('it names a %s as %s', (type, expected) => {
  expect(formatRecordKind(type, [{ type: 'memory.item', words: 'a memory' }])).toBe(expected);
});
