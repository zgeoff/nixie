import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { pickSourceRefusal } from './pick-source-refusal.ts';
import { readCommittedSources } from './read-committed-sources.ts';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-committed-sources-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  await $`git init --quiet ${root}`.quiet();

  return {
    root,
    commitAll: async () => {
      await $`git -C ${root} add --all`.quiet();
      await $`git -C ${root} -c user.name=Fern -c user.email=fern@garden.test -c commit.gpgsign=false -c core.hooksPath=/dev/null commit --quiet --message sources`.quiet();
    },
    runLister: () =>
      $`${process.execPath} ${join(import.meta.dir, '..', '..', '..', '..', 'preview', 'write-source-blobs.ts')} ${root}`
        .quiet()
        .text(),
  };
}

test('it reads the source folders and the root build files, as the container lists them', async () => {
  const ctx = await setupTest();

  for (const folder of ['adapters', 'apps', 'libs', 'modules', 'preview']) {
    await mkdir(join(ctx.root, folder));
    await writeFile(join(ctx.root, folder, 'café "menu".ts'), `the ${folder} folder\n`);
  }

  await writeFile(join(ctx.root, 'bun.lock'), 'the lock file\n');

  await ctx.commitAll();

  const refusal = pickSourceRefusal({
    committed: await readCommittedSources(ctx.root),
    served: await ctx.runLister(),
    ignored: new Set(),
  });

  expect(refusal).toBeNull();
});

test('it leaves out a root file that the image build never sees', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'bun.lock'), 'the lock file\n');
  await writeFile(join(ctx.root, 'GARDEN.md'), 'the garden\n');

  await ctx.commitAll();

  const committed = await readCommittedSources(ctx.root);

  expect(committed).toMatch(/^100644 blob [0-9a-f]{40}\tbun\.lock\0$/u);
});
