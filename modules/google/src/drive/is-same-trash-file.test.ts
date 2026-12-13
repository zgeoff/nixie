import { expect, test } from 'bun:test';
import { isSameTrashFile } from './is-same-trash-file';

test.each([
  { title: 'same file', change: {}, matches: true },
  { title: 'different account', change: { account: 'shop@example.org' }, matches: false },
  { title: 'different file', change: { file: 'b' }, matches: false },
  { title: 'different folder', change: { folder: 'receipts' }, matches: false },
  { title: 'different name', change: { name: 'Winter' }, matches: false },
  { title: 'different version', change: { version: '28' }, matches: false },
  { title: 'different type', change: { type: 'application/pdf' }, matches: false },
])('it compares the recorded and current file for the $title case', (row) => {
  const expected = {
    account: 'garden@example.org',
    file: 'a',
    folder: 'seeds',
    name: 'Plan',
    version: '27',
    type: 'text/plain',
  };

  expect(isSameTrashFile(expected, { ...expected, ...row.change })).toBe(row.matches);
});
