import { expect, test } from 'bun:test';
import { parseFindNotesInput } from './parse-find-notes-input.ts';

test('it trims the text and lowercases the tag', () => {
  expect(parseFindNotesInput({ text: ' Rye ', tag: ' Kitchen', include: 'all' })).toStrictEqual({
    kind: 'valid',
    input: { include: 'all', text: 'Rye', tag: 'kitchen' },
  });
});

test.each([
  ['neither text nor tag', { include: 'all' }, /^set text, tag or both/u],
  ['blank text', { text: '  ' }, /^set text to 1 to 200/u],
  ['an unknown include', { text: 'rye', include: 'retired' }, /^set include/u],
  ['an unknown field', { query: 'rye' }, /^remove query/u],
])('it refuses %s', (_name, input, issue) => {
  expect(parseFindNotesInput(input)).toStrictEqual({
    kind: 'invalid',
    issue: expect.stringMatching(issue),
  });
});

test('it keeps a page limit and cursor beside the text', () => {
  expect(
    parseFindNotesInput({ text: 'rye', limit: 50, after: { editedAtMs: 7, noteID: 'n-1' } }),
  ).toStrictEqual({
    kind: 'valid',
    input: { text: 'rye', limit: 50, after: { editedAtMs: 7, noteID: 'n-1' } },
  });
});
