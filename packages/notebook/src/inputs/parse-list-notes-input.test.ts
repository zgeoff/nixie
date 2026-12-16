import { expect, test } from 'bun:test';
import { parseListNotesInput } from './parse-list-notes-input.ts';

test('it accepts an empty list request as every current note', () => {
  expect(parseListNotesInput({})).toStrictEqual({ kind: 'valid', input: {} });
});

test('it accepts a page limit and the cursor of the page before', () => {
  expect(
    parseListNotesInput({ include: 'all', limit: 200, after: { editedAtMs: 7, noteID: 'n-1' } }),
  ).toStrictEqual({
    kind: 'valid',
    input: { include: 'all', limit: 200, after: { editedAtMs: 7, noteID: 'n-1' } },
  });
});

test.each([
  { name: 'a limit of zero', input: { limit: 0 }, issue: /^set limit/u },
  { name: 'a limit over 200', input: { limit: 201 }, issue: /^set limit/u },
  { name: 'a fractional limit', input: { limit: 2.5 }, issue: /^set limit/u },
  { name: 'a cursor with no note ID', input: { after: { editedAtMs: 7 } }, issue: /^set after/u },
  {
    name: 'a cursor with an extra field',
    input: { after: { editedAtMs: 7, noteID: 'n-1', title: 'x' } },
    issue: /^set after/u,
  },
  { name: 'an unknown include', input: { include: 'retired' }, issue: /^set include/u },
  { name: 'an unknown field', input: { page: 2 }, issue: /^remove page/u },
])('it refuses $name', (row) => {
  expect(parseListNotesInput(row.input)).toStrictEqual({
    kind: 'invalid',
    issue: expect.stringMatching(row.issue),
  });
});
