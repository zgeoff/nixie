import { expect, test } from 'bun:test';
import { parseNoteTags } from './parse-note-tags.ts';

test.each([
  ['garden, beds', ['garden', 'beds']],
  [' garden ,,', ['garden']],
  ['', []],
])('it reads the tags of %j', (tags, expected) => {
  expect(parseNoteTags(tags)).toStrictEqual(expected);
});
