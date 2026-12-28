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
// that keeps the assets of the release under test in one folder, and of each earlier one in another.
async function setupTest() {
  const folder = createTempDir('nixie-publish').path;
  const binPath = join(folder, 'bin');
  const assetsPath = join(folder, 'assets');
  const releasesPath = join(folder, 'releases');
  const callsPath = join(folder, 'calls');
  const summaryPath = join(folder, 'summary');
  const env = readGitEnv(folder);

  mkdirSync(binPath);
  mkdirSync(assetsPath);
  mkdirSync(join(releasesPath, 'v1.2.2'), { recursive: true });
  mkdirSync(join(folder, 'runner'));
  writeFileSync(summaryPath, '');

  const repo = await createGitRepo(env, [
    { message: 'start the garden', files: { 'beds.txt': 'peas' } },
    {
      message: 'record migrations',
      files: { 'apps/nixie/src/schema/revisions.txt': 'garden 0 create-beds aa11\n' },
    },
    {
      message: 'feat: add beds',
      files: {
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
      'if [[ -n $GH_ERROR ]]; then echo "$GH_ERROR" >&2; exit 1; fi',
      '[[ $3 == "$TAG" ]] || ASSETS="$RELEASES/$3"',
      'if [[ ! -d $ASSETS ]]; then echo "release not found" >&2; exit 1; fi',
      'if [[ $* == *"--json assets"* ]]; then ls "$ASSETS"; exit 0; fi',
      'if [[ $* == *"--json body"* ]]; then cat "$BODY"; exit 0; fi',
      'if [[ $2 == download ]]; then cat "$ASSETS/$5"; exit; fi',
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
    COMPUTER: `r/nixie-computer@sha256:${'e'.repeat(64)}`,
    DRAW: `r/nixie-draw@sha256:${'d'.repeat(64)}`,
  };

  return {
    folder,
    assetsPath,
    repoPath: repo.path,
    runGit: (...args: string[]) => runGit(repo.path, env, args),

    // a commit whose nixie has these migrations, and the one setting
    writeCommit: (migrations: readonly string[], setting: string) =>
      createGitCommit(repo.path, env, {
        'apps/nixie/src/schema/revisions.txt': migrations.map((line) => `${line}\n`).join(''),
        'apps/nixie/config.schema.json': `{"properties":{"${setting}":{}}}\n`,
      }),
    writeEmptyReleases: (tags: readonly string[]) => {
      for (const tag of tags) {
        mkdirSync(join(releasesPath, tag));
      }
    },
    writeShipped: (tag: string, text: string) => {
      mkdirSync(join(releasesPath, tag), { recursive: true });
      writeFileSync(join(releasesPath, tag, 'release.json'), text);
    },
    runScript: (name: string, extra: Readonly<Record<string, string>> = {}, cwd = repo.path) =>
      run([process.execPath, join(import.meta.dir, name)], {
        cwd,
        env: {
          ...env,
          PATH: `${binPath}:${process.env['PATH'] ?? ''}`,
          ASSETS: assetsPath,
          RELEASES: releasesPath,
          GH_ERROR: '',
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

test('it uploads the schema, then release.json with the images and the changes of the release', async () => {
  const ctx = await setupTest();
  const result = await ctx.runScript('publish-release-json.ts');

  expect({ exitCode: result.exitCode, uploads: ctx.readUploads() }).toStrictEqual({
    exitCode: 0,
    uploads: ['config.schema.json', 'release.json'],
  });

  expect(ctx.readRelease()).toMatchObject({
    format: 2,
    version: '1.2.3',
    tag: 'v1.2.3',
    commit: 'a1b2c3',
    images: {
      code: `r/nixie-code:1.2.3@sha256:${'c'.repeat(64)}`,
      computer: `r/nixie-computer:1.2.3@sha256:${'e'.repeat(64)}`,
    },
    since: 'v1.2.2',
    migrations: [{ owner: 'garden', name: 'add-notes' }],
    settings: { asset: 'config.schema.json', added: ['origin'], removed: ['hue'] },
  });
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

test('it publishes nothing when the current tag is the only release tag', async () => {
  const ctx = await setupTest();

  await ctx.runGit('tag', '-d', 'v1.2.2');

  const result = await ctx.runScript('publish-release-json.ts');

  expect({
    exitCode: result.exitCode,
    uploads: ctx.readUploads(),
    stderr: result.stderr,
  }).toStrictEqual({
    exitCode: 1,
    uploads: [],
    stderr: expect.stringContaining('no release tag comes before v1.2.3'),
  });
});

test.each([
  ['apps/nixie/config.schema.json', 'HEAD~2'],
  ['apps/nixie/src/schema/revisions.txt', 'HEAD~3'],
])('it publishes nothing when the prior release lacks %s', async (path, revision) => {
  const ctx = await setupTest();

  await ctx.runGit('tag', '-f', 'v1.2.2', revision);

  const result = await ctx.runScript('publish-release-json.ts');

  expect({ exitCode: result.exitCode, uploads: ctx.readUploads() }).toStrictEqual({
    exitCode: 1,
    uploads: [],
  });

  expect(result.stderr).toContain(path);
});

test('it compares a rehearsal with the release before the tagged commit', async () => {
  const ctx = await setupTest();

  await ctx.runGit('tag', 'v0.0.0-rehearsal');

  const result = await ctx.runScript('publish-release-json.ts', {
    TAG: 'v0.0.0-rehearsal',
    VERSION: '0.0.0-rehearsal',
  });

  expect({ exitCode: result.exitCode, release: ctx.readRelease() }).toStrictEqual({
    exitCode: 0,
    release: {
      format: 2,
      version: '0.0.0-rehearsal',
      tag: 'v0.0.0-rehearsal',
      commit: 'a1b2c3',
      images: {
        nixie: `r/nixie:0.0.0-rehearsal@sha256:${'a'.repeat(64)}`,
        backup: `r/nixie-backup:0.0.0-rehearsal@sha256:${'b'.repeat(64)}`,
        code: `r/nixie-code:0.0.0-rehearsal@sha256:${'c'.repeat(64)}`,
        computer: `r/nixie-computer:0.0.0-rehearsal@sha256:${'e'.repeat(64)}`,
        draw: `r/nixie-draw:0.0.0-rehearsal@sha256:${'d'.repeat(64)}`,
      },
      since: 'v1.2.2',
      migrations: [{ owner: 'garden', name: 'add-notes' }],
      settings: { asset: 'config.schema.json', added: ['origin'], removed: ['hue'] },
    },
  });
});

test('it leaves out what the last release shipped from a commit after its tag', async () => {
  const ctx = await setupTest();

  const shipped = await ctx.writeCommit(
    ['garden 0 create-beds aa11', 'garden 1 add-notes cc33', 'shed 0 create-tools bb22'],
    'port',
  );

  ctx.writeShipped('v1.2.3', JSON.stringify({ tag: 'v1.2.3', commit: shipped }));

  await ctx.writeCommit(
    [
      'garden 0 create-beds aa11',
      'garden 1 add-notes cc33',
      'shed 0 create-tools bb22',
      'shed 1 add-shelves dd44',
    ],
    'colour',
  );

  await ctx.runGit('tag', 'v1.2.4');

  const result = await ctx.runScript('publish-release-json.ts', { TAG: 'v1.2.4' });

  expect({ exitCode: result.exitCode, stderr: result.stderr }).toStrictEqual({
    exitCode: 0,
    stderr: '',
  });

  expect(ctx.readRelease()).toMatchObject({
    since: 'v1.2.3',
    migrations: [{ owner: 'shed', name: 'add-shelves' }],
    settings: { added: ['colour'], removed: ['port'] },
  });
});

test.each([
  ['whose release lacks release.json', ['v1.2.3']],
  ['with no release', []],
])('it counts the changes of a skipped version %s', async (_name, released) => {
  const ctx = await setupTest();
  const shipped = await ctx.runGit('rev-parse', 'v1.2.2');

  ctx.writeShipped('v1.2.2', JSON.stringify({ tag: 'v1.2.2', commit: shipped.trim() }));
  ctx.writeEmptyReleases(released);

  await ctx.writeCommit(
    ['garden 0 create-beds aa11', 'garden 1 add-notes cc33', 'shed 0 create-tools bb22'],
    'port',
  );

  await ctx.runGit('tag', 'v1.2.4');

  const result = await ctx.runScript('publish-release-json.ts', { TAG: 'v1.2.4' });

  expect({ exitCode: result.exitCode, stderr: result.stderr }).toStrictEqual({
    exitCode: 0,
    stderr: '',
  });

  expect(ctx.readRelease()).toMatchObject({
    since: 'v1.2.2',
    migrations: [
      { owner: 'garden', name: 'add-notes' },
      { owner: 'shed', name: 'create-tools' },
    ],
    settings: { added: ['port'], removed: ['hue'] },
  });
});

test('it goes past a skipped version to the nearest shipped one, not the highest', async () => {
  const ctx = await setupTest();
  const highest = await ctx.runGit('rev-parse', 'v1.2.3');

  const nearest = await ctx.writeCommit(
    ['garden 0 create-beds aa11', 'garden 1 add-notes cc33', 'shed 0 create-tools bb22'],
    'port',
  );

  await ctx.runGit('tag', 'v1.1.9');

  ctx.writeShipped('v1.2.3', JSON.stringify({ tag: 'v1.2.3', commit: highest.trim() }));
  ctx.writeShipped('v1.1.9', JSON.stringify({ tag: 'v1.1.9', commit: nearest }));

  await ctx.writeCommit(['garden 0 create-beds aa11'], 'port');
  await ctx.runGit('tag', 'v1.2.4');
  await ctx.writeCommit(['garden 0 create-beds aa11'], 'colour');
  await ctx.runGit('tag', 'v1.2.5');

  const result = await ctx.runScript('publish-release-json.ts', { TAG: 'v1.2.5' });

  expect({ exitCode: result.exitCode, stderr: result.stderr }).toStrictEqual({
    exitCode: 0,
    stderr: '',
  });

  expect(ctx.readRelease()).toMatchObject({
    since: 'v1.1.9',
    migrations: [],
    settings: { added: ['colour'], removed: ['port'] },
  });
});

test('it finds a shipped version on a merged branch behind a skipped one', async () => {
  const ctx = await setupTest();

  await ctx.runGit('checkout', '--quiet', '-b', 'side', 'v1.2.2');

  const shipped = await ctx.writeCommit(['garden 0 create-beds aa11'], 'port');

  await ctx.runGit('tag', 'v1.2.9');

  ctx.writeShipped('v1.2.9', JSON.stringify({ tag: 'v1.2.9', commit: shipped }));

  await ctx.runGit('checkout', '--quiet', '-b', 'trunk', 'v1.2.3');
  await ctx.writeCommit(['garden 0 create-beds aa11'], 'hue');
  await ctx.runGit('tag', 'v1.3.0');
  await ctx.runGit('merge', '--quiet', '--strategy=ours', '--message=merge the side', 'side');
  await ctx.writeCommit(['garden 0 create-beds aa11'], 'colour');
  await ctx.runGit('tag', 'v1.3.1');

  const result = await ctx.runScript('publish-release-json.ts', { TAG: 'v1.3.1' });

  expect({ exitCode: result.exitCode, stderr: result.stderr }).toStrictEqual({
    exitCode: 0,
    stderr: '',
  });

  expect(ctx.readRelease()).toMatchObject({
    since: 'v1.2.9',
    settings: { added: ['colour'], removed: ['port'] },
  });
});

test.each([
  ['before its own tag', 'v1.2.2~1'],
  ['after the commit that ships now', 'later'],
])('it publishes nothing when the last release names a commit %s', async (_name, revision) => {
  const ctx = await setupTest();

  await ctx.runGit('checkout', '--quiet', '-b', 'later');
  await ctx.writeCommit(['garden 0 create-beds aa11'], 'port');
  await ctx.runGit('checkout', '--quiet', 'v1.2.3');

  const commit = await ctx.runGit('rev-parse', revision);

  ctx.writeShipped('v1.2.2', JSON.stringify({ tag: 'v1.2.2', commit: commit.trim() }));

  const result = await ctx.runScript('publish-release-json.ts');

  expect({
    exitCode: result.exitCode,
    uploads: ctx.readUploads(),
    stderr: result.stderr,
  }).toStrictEqual({
    exitCode: 1,
    uploads: [],
    stderr: expect.stringContaining('release.json of v1.2.2 names commit'),
  });
});

test('it publishes nothing when gh cannot read the last release', async () => {
  const ctx = await setupTest();
  const result = await ctx.runScript('publish-release-json.ts', { GH_ERROR: 'HTTP 502' });

  expect({
    exitCode: result.exitCode,
    uploads: ctx.readUploads(),
    stderr: result.stderr,
  }).toStrictEqual({
    exitCode: 1,
    uploads: [],
    stderr: expect.stringContaining('gh could not read the release v1.2.2: HTTP 502'),
  });
});

test('it stops before release.json when an upload fails, and a rerun uploads only the rest', async () => {
  const ctx = await setupTest();
  const failed = await ctx.runScript('publish-release-json.ts', { FAILS: 'release.json' });

  const left = readdirSync(ctx.assetsPath);

  const again = await ctx.runScript('publish-release-json.ts');

  expect({
    codes: [failed.exitCode, again.exitCode],
    left,
    uploads: ctx.readUploads(),
  }).toStrictEqual({
    codes: [1, 0],
    left: ['config.schema.json'],
    uploads: ['config.schema.json', 'release.json'],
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
      /^## Features\n\n- add beds\n\n## Images\n\n- `r\/nixie:1\.2\.3@[^]*r\/nixie-computer:1\.2\.3@[^]*garden: add-notes[^]*origin[^]*hue/u,
    ),
    again: notes,
  });
});
