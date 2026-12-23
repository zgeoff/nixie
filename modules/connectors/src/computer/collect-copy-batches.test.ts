import { expect, test } from 'bun:test';
import { batchBytes, collectCopyBatches } from './collect-copy-batches';
import type { FolderEntry } from './copy-computer-folder';

// each member below takes a header and its content in blocks of 512 bytes
test.each([
  {
    title: 'one archive for two files that fill it',
    sizes: [batchBytes / 2 - 512, batchBytes / 2 - 512],
    batches: [2],
  },
  {
    title: 'two archives for two files one byte past it',
    sizes: [batchBytes / 2 - 512, batchBytes / 2 - 511],
    batches: [1, 1],
  },
])('it makes $title', (row) => {
  const entries = row.sizes.map((bytes, index): FolderEntry => ({
    kind: 'file',
    mode: '644',
    bytes,
    target: '',
    path: `f${String(index)}`,
  }));

  const result = collectCopyBatches(entries);

  expect(result.batches.map((batch) => batch.length)).toStrictEqual([...row.batches]);
});

test('it counts the extra header of a long name against the archive', () => {
  const half: FolderEntry = {
    kind: 'file',
    mode: '644',
    bytes: batchBytes / 2 - 512,
    target: '',
    path: 'a',
  };

  const named: FolderEntry = { ...half, path: 'n'.repeat(100) };
  const result = collectCopyBatches([half, named]);

  expect(result.batches.map((batch) => batch.length)).toStrictEqual([1, 1]);
});

test('it sends a file that no archive holds apart, and leaves out the folders', () => {
  const large: FolderEntry = {
    kind: 'file',
    mode: '644',
    bytes: batchBytes,
    target: '',
    path: 'big',
  };

  const folder: FolderEntry = { kind: 'dir', mode: '755', bytes: 0, target: '', path: 'dir' };
  const result = collectCopyBatches([folder, large]);

  expect(result).toStrictEqual({ batches: [], large: [large] });
});
