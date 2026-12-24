import { expect, onTestFinished, test } from 'bun:test';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { collectNameListFaults } from './collect-name-list-faults.ts';
import { PUBLIC_NAMES_PATH } from './constants.ts';
import { readPublicNames } from './read-public-names.ts';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-public-names-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const repo = join(import.meta.dir, '../..');
  const folders = ['modules/kernel', 'modules/events', 'modules/storage', 'libs/logger'];
  const parts = folders.flatMap((folder) => [`${folder}/package.json`, `${folder}/src`]);

  await Promise.all(
    parts.map((part) => cp(join(repo, part), join(root, part), { recursive: true })),
  );

  await cp(
    join(repo, 'modules/kernel/public-names.txt'),
    join(root, 'modules/kernel/public-names.txt'),
  );

  const fieldFile = Bun.file(join(root, 'modules/kernel/src/authoring/field.ts'));

  return {
    renameInField: async (from: string, to: string) => {
      const source = await fieldFile.text();

      invariant(source.includes(from));

      await Bun.write(fieldFile, source.replace(from, to));
    },
    readPublicNames: () => readPublicNames(root),
  };
}

test.each([
  { title: 'a field builder', from: 'trigger: () =>', to: 'wake: () =>' },
  { title: 'a key of a trigger', from: 'match: z.json()', to: 'filter: z.json()' },
  { title: 'a key of a subject', from: 'id: z.string().min(1)', to: 'recordID: z.string().min(1)' },
])('it refuses the list when a change renames $title', async (row) => {
  const ctx = await setupTest();

  await ctx.renameInField(row.from, row.to);

  const names = await ctx.readPublicNames();

  expect(collectNameListFaults(PUBLIC_NAMES_PATH, names)).not.toBeEmpty();
});
