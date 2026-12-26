import { expect, test } from 'bun:test';
import { isSameTrashFile } from './is-same-trash-file.ts';

test.each([
  { title: 'the same file', change: {}, isSame: true },
  { title: 'another file', change: { googleID: 'b' }, isSame: false },
  { title: 'another folder', change: { folder: 'receipts' }, isSame: false },
  { title: 'another name', change: { name: 'Winter' }, isSame: false },
  { title: 'another version', change: { version: '28' }, isSame: false },
  { title: 'another type', change: { mimeType: 'application/pdf' }, isSame: false },
])('it says whether the card showed $title', (row) => {
  const shown = {
    googleID: 'a',
    folder: 'plans',
    name: 'Summer',
    version: '27',
    mimeType: 'text/plain',
  };

  expect(isSameTrashFile(shown, { ...shown, ...row.change })).toBe(row.isSame);
});
