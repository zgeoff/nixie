import { expect, test } from 'bun:test';
import { collectCopyBatches } from './collect-copy-batches.ts';
import type { FolderEntry } from './types.ts';

// One archive holds 983,040 bytes. Each member takes a header and its content in blocks of 512.
test.each([
  { title: 'one archive for two files that fill it', sizes: [491_008, 491_008], batches: [2] },
  {
    title: 'two archives for two files one byte past it',
    sizes: [491_008, 491_009],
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
  const half: FolderEntry = { kind: 'file', mode: '644', bytes: 491_008, target: '', path: 'a' };
  const named: FolderEntry = { ...half, path: 'n'.repeat(100) };
  const result = collectCopyBatches([half, named]);

  expect(result.batches.map((batch) => batch.length)).toStrictEqual([1, 1]);
});

test('it sends a file that no archive holds apart, and leaves out the folders', () => {
  const large: FolderEntry = { kind: 'file', mode: '644', bytes: 983_040, target: '', path: 'big' };
  const folder: FolderEntry = { kind: 'dir', mode: '755', bytes: 0, target: '', path: 'dir' };
  const result = collectCopyBatches([folder, large]);

  expect(result).toStrictEqual({ batches: [], large: [large] });
});
