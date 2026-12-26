import { expect, test } from 'bun:test';
import { findFolderMismatch } from './find-folder-mismatch.ts';
import type { FolderEntry } from './types.ts';

test.each<{ title: string; held: Partial<FolderEntry> }>([
  { title: 'mode', held: { mode: '600' } },
  { title: 'size', held: { bytes: 4 } },
  { title: 'kind', held: { kind: 'dir' } },
  { title: 'link target', held: { target: 'b' } },
])('it names an entry that differs in its $title', (row) => {
  const old: FolderEntry = { kind: 'file', mode: '644', bytes: 5, target: '', path: 'a' };

  expect(findFolderMismatch([old], [{ ...old, ...row.held }])).toBe(
    'a has other contents or permissions',
  );
});

test('it names an entry the new folder lacks', () => {
  const old: FolderEntry = { kind: 'file', mode: '644', bytes: 5, target: '', path: 'a' };

  expect(findFolderMismatch([old], [])).toBe('a is missing');
});

test('it names an entry the new folder holds and the old one lacks', () => {
  const link: FolderEntry = { kind: 'link', mode: '777', bytes: 0, target: 'x', path: 'link' };

  expect(findFolderMismatch([], [link])).toBe('link is extra');
});

test('it returns null for the same entries in another order', () => {
  const file: FolderEntry = { kind: 'file', mode: '644', bytes: 5, target: '', path: 'a' };
  const folder: FolderEntry = { kind: 'dir', mode: '755', bytes: 0, target: '', path: 'd' };

  expect(findFolderMismatch([file, folder], [folder, file])).toBeNull();
});
