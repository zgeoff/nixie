import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { servedSourceFolders } from './served-blobs-argv.ts';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-source-blobs-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const lister = join(import.meta.dir, '..', '..', '..', '..', 'preview', 'write-source-blobs.ts');

  return { root, runLister: () => $`${process.execPath} ${lister} ${root}`.quiet().text() };
}

test('it lists the root files and source folders of the image, with the blob id git gives each file', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'bun.lock'), 'the lock file\n');

  for (const folder of [...servedSourceFolders, 'docs']) {
    await mkdir(join(ctx.root, folder, 'node_modules'), { recursive: true });
    await writeFile(join(ctx.root, folder, 'notes.txt'), `the ${folder} folder\n`);
    await writeFile(join(ctx.root, folder, 'node_modules', 'skipped.js'), 'skipped\n');
  }

  const listed = await ctx.runLister();

  const expected = await Promise.all(
    ['bun.lock', ...servedSourceFolders.map((folder) => `${folder}/notes.txt`)].map(
      async (path) => {
        const blob = await $`git hash-object ${join(ctx.root, path)}`.quiet().text();

        return `${blob.trim()} ${path}`;
      },
    ),
  );

  expect(listed.trim().split('\n')).toStrictEqual(expected);
});
