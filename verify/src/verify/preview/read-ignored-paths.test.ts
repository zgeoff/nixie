import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { readIgnoredPaths } from './read-ignored-paths.ts';

test('it returns only the ignored paths, each by its literal name', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nixie-ignored-paths-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  await $`git init --quiet ${root}`.quiet();

  await writeFile(join(root, '.gitignore'), '*.gen.ts\n');

  const ignored = await readIgnoredPaths(root, ['apps/café.gen.ts', 'apps/café.ts']);

  expect(ignored).toStrictEqual(new Set(['apps/café.gen.ts']));
});
