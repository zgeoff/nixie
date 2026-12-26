import { expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { readStagedSets } from './read-staged-sets.ts';

test('it names each set, oldest first, and nothing else in the folder', () => {
  const folder = createTempDir('nixie-staged').path;

  for (const name of ['000000000043', '000000000041', 'restore-check']) {
    mkdirSync(join(folder, name));
  }

  writeFileSync(join(folder, 'floor.json'), '{}');
  symlinkSync(tmpdir(), join(folder, '000000000042'));

  expect(readStagedSets(folder)).toStrictEqual(['000000000041', '000000000043']);
});

test('it names no set for a folder that does not exist', () => {
  const folder = createTempDir('nixie-staged').path;

  expect(readStagedSets(join(folder, 'missing'))).toStrictEqual([]);
});
