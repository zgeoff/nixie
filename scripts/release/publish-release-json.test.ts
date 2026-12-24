import { expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { createGitCommit, createGitRepo, readGitEnv, runGit } from '@zgeoff/testing/git';
import { run } from '@zgeoff/testing/process';

// A repository with two releases, the second with one more migration and another setting, and a gh
// that keeps the assets of the second one in a folder.
async function setupTest() {
  const folder = createTempDir('nixie-publish').path;
  const binPath = join(folder, 'bin');
  const assetsPath = join(folder, 'assets');
  const callsPath = join(folder, 'calls');
  const summaryPath = join(folder, 'summary');
  const env = readGitEnv(folder);

  mkdirSync(binPath);
  mkdirSync(assetsPath);
  mkdirSync(join(folder, 'runner'));
  writeFileSync(summaryPath, '');

  const recipe = readFileSync(
    join(import.meta.dir, '..', '..', 'deploy', 'compose', 'compose.yaml'),
    'utf8',
  );

  const repo = await createGitRepo(env, [
    {
      message: 'feat: add beds',
      files: {
        'deploy/compose/compose.yaml': recipe,
        'deploy/compose/config.yaml': 'origin: http://localhost:8080\n',
        'deploy/compose/backup.env': 'NIXIE_BACKUP_DATA_PASSWORD=\n',
        'deploy/compose/secrets/.gitignore': '*\n',
        'apps/nixie/src/schema/revisions.txt': 'garden 0 create-beds aa11\n',
        'apps/nixie/config.schema.json': '{"properties":{"hue":{}}}\n',
      },
    },
  ]);

  await runGit(repo.path, env, ['tag', 'v1.2.2']);

  await createGitCommit(repo.path, env, {
    'apps/nixie/src/schema/revisions.txt': 'garden 0 create-beds aa11\ngarden 1 add-notes cc33\n',
    'apps/nixie/config.schema.json': '{"properties":{"origin":{}}}\n',
  });

  await runGit(repo.path, env, ['tag', 'v1.2.3']);

  writeFileSync(
    join(binPath, 'gh'),
    [
      '#!/usr/bin/env bash',
      'if [[ $* == *"--json assets"* ]]; then ls "$ASSETS"; exit 0; fi',
      'if [[ $* == *"--json body"* ]]; then cat "$BODY"; exit 0; fi',
      'name=$(basename "$4")',
      '[[ $name == "$FAILS" ]] && exit 1',
      'echo "$name" >> "$CALLS"',
      'cp "$4" "$ASSETS/"',
      '',
    ].join('\n'),
  );

  chmodSync(join(binPath, 'gh'), 0o755);
  writeFileSync(join(folder, 'body'), '## Features\n\n- add beds\n');

  const images = {
    NIXIE: `r/nixie@sha256:${'a'.repeat(64)}`,
    BACKUP: `r/nixie-backup@sha256:${'b'.repeat(64)}`,
    CODE: `r/nixie-code@sha256:${'c'.repeat(64)}`,
  };

  return {
    folder,
    assetsPath,
    repoPath: repo.path,
    runScript: (name: string, extra: Readonly<Record<string, string>> = {}, cwd = repo.path) =>
      run([process.execPath, join(import.meta.dir, name)], {
        cwd,
        env: {
          ...env,
          PATH: `${binPath}:${process.env['PATH'] ?? ''}`,
          ASSETS: assetsPath,
          CALLS: callsPath,
          FAILS: '',
          BODY: join(folder, 'body'),
          RUNNER_TEMP: join(folder, 'runner'),
          GITHUB_STEP_SUMMARY: summaryPath,
          TAG: 'v1.2.3',
          VERSION: '1.2.3',
          SHA: 'a1b2c3',
          ...images,
          ...extra,
        },
      }),
    readUploads: () =>
      existsSync(callsPath) ? readFileSync(callsPath, 'utf8').trim().split('\n') : [],
    readRelease: (): unknown => JSON.parse(readFileSync(join(assetsPath, 'release.json'), 'utf8')),
  };
}

test('it uploads the schema and the recipe on the images of the release, and release.json last', async () => {
  const ctx = await setupTest();
  const result = await ctx.runScript('publish-release-json.ts');

  expect({ exitCode: result.exitCode, uploads: ctx.readUploads() }).toStrictEqual({
    exitCode: 0,
    uploads: ['config.schema.json', 'nixie-compose.tar.gz', 'compose.yaml', 'release.json'],
  });

  const recipe: unknown = Bun.YAML.parse(
    readFileSync(join(ctx.assetsPath, 'compose.yaml'), 'utf8'),
  );

  expect({ recipe, release: ctx.readRelease() }).toMatchObject({
    recipe: {
      services: {
        nixie: { image: `r/nixie:1.2.3@sha256:${'a'.repeat(64)}` },
        backup: { image: `r/nixie-backup:1.2.3@sha256:${'b'.repeat(64)}` },
      },
    },
    release: {
      format: 2,
      version: '1.2.3',
      tag: 'v1.2.3',
      commit: 'a1b2c3',
      images: { code: `r/nixie-code:1.2.3@sha256:${'c'.repeat(64)}` },
      since: 'v1.2.2',
      migrations: [{ owner: 'garden', name: 'add-notes' }],
      settings: { asset: 'config.schema.json', added: ['origin'], removed: ['hue'] },
    },
  });
});

test('it packs the files that take secrets so that nobody else on the host can read them', async () => {
  const ctx = await setupTest();

  await ctx.runScript('publish-release-json.ts');

  const listed = await run(['tar', '-tvzf', join(ctx.assetsPath, 'nixie-compose.tar.gz')]);

  expect(
    listed.stdout
      .split('\n')
      .filter((line) => /backup\.env$|secrets\/$/u.test(line))
      .map((line) => line.split(' ', 1).join('')),
  ).toIncludeSameMembers(['-rw-------', 'drwx------']);
});

test.each([
  ['no history', '--depth=1', 'check out with fetch-depth: 0'],
  ['no tags', '--no-tags', 'holds no tag v1.2.3'],
])('it publishes nothing from a checkout with %s', async (_name, flag, detail) => {
  const ctx = await setupTest();

  const clonePath = join(ctx.folder, 'clone');

  await run(['git', 'clone', '--quiet', flag, `file://${ctx.repoPath}`, clonePath]);

  const result = await ctx.runScript('publish-release-json.ts', {}, clonePath);

  expect({ exitCode: result.exitCode, uploads: ctx.readUploads() }).toStrictEqual({
    exitCode: 1,
    uploads: [],
  });

  expect(result.stderr).toContain(detail);
});

test('it stops before release.json when an upload fails, and a rerun uploads only the rest', async () => {
  const ctx = await setupTest();
  const failed = await ctx.runScript('publish-release-json.ts', { FAILS: 'compose.yaml' });

  const left = readdirSync(ctx.assetsPath).toSorted();

  const again = await ctx.runScript('publish-release-json.ts');

  expect({
    codes: [failed.exitCode, again.exitCode],
    left,
    uploads: ctx.readUploads(),
  }).toStrictEqual({
    codes: [1, 0],
    left: ['config.schema.json', 'nixie-compose.tar.gz'],
    uploads: ['config.schema.json', 'nixie-compose.tar.gz', 'compose.yaml', 'release.json'],
  });
});

test('it writes the notes below what the release says, and the same ones on a rerun', async () => {
  const ctx = await setupTest();

  const notesPath = join(ctx.folder, 'runner', 'body.md');

  await ctx.runScript('write-release-notes.ts');

  const notes = readFileSync(notesPath, 'utf8');

  // the first attempt published its notes before a later step failed
  writeFileSync(join(ctx.folder, 'body'), notes);

  await ctx.runScript('write-release-notes.ts');

  expect({ notes, again: readFileSync(notesPath, 'utf8') }).toStrictEqual({
    notes: expect.stringMatching(
      /^## Features\n\n- add beds\n\n## Images\n\n- `r\/nixie:1\.2\.3@[^]*garden: add-notes[^]*origin[^]*hue/u,
    ),
    again: notes,
  });
});
