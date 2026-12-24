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
    changeField: async (from: string, to: string) => {
      const source = await fieldFile.text();

      invariant(source.includes(from));

      await Bun.write(fieldFile, source.replace(from, to));
    },
    readPublicNames: () => readPublicNames(root),
  };
}

test.each([
  {
    title: 'renames a key of a trigger',
    from: 'match: z.json()',
    to: 'filter: z.json()',
    added: ['field.trigger.filter'],
    removed: ['field.trigger.match'],
  },
  {
    title: 'renames a key of a subject',
    from: 'id: z.string().min(1)',
    to: 'recordID: z.string().min(1)',
    added: ['field.subject.recordID'],
    removed: ['field.subject.id'],
  },
  {
    title: 'adds a key to a limit',
    from: 'spent: z.number(),',
    to: 'spent: z.number(), unit: z.string(),',
    added: ['field.limit.unit'],
    removed: [],
  },
  {
    title: 'removes a key of a limit',
    from: 'spent: z.number(),',
    to: '',
    added: [],
    removed: ['field.limit.spent'],
  },
])('it refuses the list, and says how to write it, when a change $title', async (row) => {
  const ctx = await setupTest();

  await ctx.changeField(row.from, row.to);

  const names = await ctx.readPublicNames();

  expect(collectNameListFaults(PUBLIC_NAMES_PATH, names)).toStrictEqual([
    ...row.added.map(
      (name) =>
        `modules/kernel/public-names.txt lacks the public name @heynixie/kernel ${name}. Run \`bun run public-names\`, and commit the list`,
    ),
    ...row.removed.map(
      (name) =>
        `modules/kernel/public-names.txt lists @heynixie/kernel ${name}, which is no public name of the package. Run \`bun run public-names\`, and commit the list`,
    ),
  ]);
});
