import { expect, test } from 'bun:test';
import { parseForgetNoteInput } from './parse-forget-note-input.ts';

test.each([
  { name: 'no version', input: { noteID: 'n-1' } },
  { name: 'a version of zero', input: { noteID: 'n-1', version: 0 } },
  { name: 'a version that is not a whole number', input: { noteID: 'n-1', version: 1.5 } },
])('it refuses a forget with $name', (row) => {
  expect(parseForgetNoteInput(row.input)).toStrictEqual({
    kind: 'invalid',
    issue: 'set version to the version notebook.read returned',
  });
});

test('it takes a forget with the note ID and the version read', () => {
  expect(parseForgetNoteInput({ noteID: 'n-1', version: 3 })).toStrictEqual({
    kind: 'valid',
    input: { noteID: 'n-1', version: 3 },
  });
});
