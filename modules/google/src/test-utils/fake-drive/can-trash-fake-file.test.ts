import { expect, test } from 'bun:test';
import { canTrashFakeFile } from './can-trash-fake-file';

test.each([
  { title: 'only a move to trash', allowed: true, body: { trashed: true }, canTrash: true },
  { title: 'restoring a file', allowed: false, body: { trashed: false }, canTrash: true },
  {
    title: 'renaming during trash',
    allowed: false,
    body: { trashed: true, name: 'Other' },
    canTrash: true,
  },
  { title: 'a move without permission', allowed: false, body: { trashed: true }, canTrash: false },
])('it checks $title on a file metadata update', (row) => {
  expect(canTrashFakeFile(row.body, row.canTrash)).toBe(row.allowed);
});
