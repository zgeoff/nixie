import { expect, test } from 'bun:test';
import { parseEditNoteInput } from './parse-edit-note-input.ts';

test('it trims the title and keeps tags lowercased, trimmed and without repeats', () => {
  expect(
    parseEditNoteInput({ noteID: 'n-1', title: ' Hedge ', tags: ['Garden', ' garden', 'Tools'] }),
  ).toStrictEqual({
    kind: 'valid',
    input: { noteID: 'n-1', title: 'Hedge', tags: ['garden', 'tools'] },
  });
});

test('it keeps the version the edit was made from', () => {
  expect(parseEditNoteInput({ noteID: 'n-1', version: 3, body: 'Pots.' })).toStrictEqual({
    kind: 'valid',
    input: { noteID: 'n-1', version: 3, body: 'Pots.' },
  });
});

test.each([
  ['a missing noteID', { body: 'x' }, /^set noteID/u],
  ['nothing to change', { noteID: 'n-1' }, /^set at least one of/u],
  ['an unknown field', { noteID: 'n-1', colour: 'red' }, /^remove colour/u],
  ['a blank title', { noteID: 'n-1', title: '  ' }, /^set title/u],
  ['a title of 201 characters', { noteID: 'n-1', title: 'a'.repeat(201) }, /at most 200/u],
  ['a body of 20001 characters', { noteID: 'n-1', body: 'a'.repeat(20_001) }, /at most 20000/u],
  ['a tag list that is text', { noteID: 'n-1', tags: 'garden' }, /^set tags/u],
  [
    '21 tags',
    { noteID: 'n-1', tags: Array.from({ length: 21 }, (_tag, index) => `t${index}`) },
    /at most 20/u,
  ],
  ['a text isPrivate', { noteID: 'n-1', isPrivate: 'yes' }, /^set isPrivate/u],
  ['a version of zero', { noteID: 'n-1', version: 0, body: 'x' }, /^set version/u],
  ['a version that is text', { noteID: 'n-1', version: '2', body: 'x' }, /^set version/u],
  ['a version with nothing to change', { noteID: 'n-1', version: 2 }, /^set at least one of/u],
])('it refuses %s', (_name, input, issue) => {
  expect(parseEditNoteInput(input)).toStrictEqual({
    kind: 'invalid',
    issue: expect.stringMatching(issue),
  });
});
