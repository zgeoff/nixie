import { expect, test } from 'bun:test';
import { chmodSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { createGitRepo, readGitEnv, runGit } from '@zgeoff/testing/git';
import { run } from '@zgeoff/testing/process';

// A repository that holds one commit, and a docker over a registry of files, one per tag, that holds
// the digest the tag names.
async function setupTest() {
  const folder = createTempDir('nixie-rehearsal').path;
  const binPath = join(folder, 'bin');
  const tagsPath = join(folder, 'tags');
  const env = readGitEnv(folder);

  mkdirSync(binPath);
  mkdirSync(tagsPath);
  mkdirSync(join(folder, 'runner'));
  writeFileSync(join(folder, 'summary'), '');

  const repo = await createGitRepo(env, [
    {
      message: 'feat: add beds',
      files: {
        'apps/nixie/src/schema/revisions.txt': 'garden 0 create-beds aa11\n',
        'apps/nixie/config.schema.json': '{"properties":{"hue":{}}}\n',
      },
    },
  ]);

  writeFileSync(
    join(binPath, 'docker'),
    [
      '#!/usr/bin/env bash',
      'file() { echo "$TAGS/$(tr / _ <<< "$1")"; }',
      'if [[ $1 == pull ]]; then [[ -z $PRIVATE || $5 != "$PRIVATE"* ]]; exit; fi',
      'if [[ $3 == inspect ]]; then',
      '  if [[ ! -f $(file "$4") ]]; then echo "ERROR: $4: not found" >&2; exit 1; fi',
      '  digest=$(cat "$(file "$4")")',
      '  if [[ $6 == "{{.Manifest.Digest}}" ]]; then echo "$digest$MOVED"; exit 0; fi',
      '  printf \'{"digest":"%s"}\' "$digest"; exit 0',
      'fi',
      'printf "%s" "$(cut -d@ -f2 <<< "$7")" > "$(file "$6")"',
      '',
    ].join('\n'),
  );

  chmodSync(join(binPath, 'docker'), 0o755);

  return {
    addTag: (tag: string) => runGit(repo.path, env, ['tag', tag]),
    readTags: () => readdirSync(tagsPath).toSorted(),
    rehearse: (extra: Readonly<Record<string, string>> = {}) =>
      run([process.execPath, join(import.meta.dir, 'rehearse-release.ts')], {
        cwd: repo.path,
        env: {
          ...env,
          PATH: `${binPath}:${process.env['PATH'] ?? ''}`,
          TAGS: tagsPath,
          PRIVATE: '',
          MOVED: '',
          RUNNER_TEMP: join(folder, 'runner'),
          GITHUB_STEP_SUMMARY: join(folder, 'summary'),
          GITHUB_SHA: 'a1b2c3',
          NIXIE: `r/nixie@sha256:${'a'.repeat(64)}`,
          BACKUP: `r/nixie-backup@sha256:${'b'.repeat(64)}`,
          CODE: `r/nixie-code@sha256:${'c'.repeat(64)}`,
          COMPUTER: `r/nixie-computer@sha256:${'e'.repeat(64)}`,
          DRAW: `r/nixie-draw@sha256:${'d'.repeat(64)}`,
          ...extra,
        },
      }),
  };
}

test('it takes every image through the release under a rehearsal version', async () => {
  const ctx = await setupTest();

  await ctx.addTag('v1.2.3');

  const result = await ctx.rehearse();

  expect({ exitCode: result.exitCode, tags: ctx.readTags() }).toStrictEqual({
    exitCode: 0,
    tags: [
      'r_nixie-backup:0.0.0-rehearsal',
      'r_nixie-code:0.0.0-rehearsal',
      'r_nixie-computer:0.0.0-rehearsal',
      'r_nixie-draw:0.0.0-rehearsal',
      'r_nixie:0.0.0-rehearsal',
    ],
  });
});

test.each([
  ['a tag of release.json leads to another digest', { MOVED: '-moved' }, 'but r/nixie:'],
  ['an image does not pull', { PRIVATE: 'r/nixie-draw' }, "doesn't pull with no sign-in"],
])('it fails when %s', async (_name, extra, detail) => {
  const ctx = await setupTest();

  await ctx.addTag('v1.2.3');

  const result = await ctx.rehearse(extra);

  expect({ exitCode: result.exitCode, said: result.stdout + result.stderr }).toStrictEqual({
    exitCode: 1,
    said: expect.stringContaining(detail),
  });
});

test('it fails in a checkout that holds no release tag', async () => {
  const ctx = await setupTest();
  const result = await ctx.rehearse();

  expect({ exitCode: result.exitCode, stderr: result.stderr }).toStrictEqual({
    exitCode: 1,
    stderr: expect.stringContaining('check out with fetch-depth: 0'),
  });
});
