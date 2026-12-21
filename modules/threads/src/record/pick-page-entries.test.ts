import { expect, test } from 'bun:test';
import { pickPageEntries } from './pick-page-entries.ts';

test.each([
  ['every entry that fits with the commas between them', [['ab', 'cd'], 9], ['ab', 'cd']],
  ['one entry fewer when a comma passes the bytes', [['ab', 'cd'], 8], ['ab']],
  ['the first entry even past the bytes', [['abcdef', 'gh'], 2], ['abcdef']],
] as const)('it takes %s', (_name, [entries, maxBytes], expected) => {
  expect(pickPageEntries(entries, maxBytes)).toStrictEqual(expected);
});
