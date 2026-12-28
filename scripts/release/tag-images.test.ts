import { expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';

function setupTest() {
  const folder = createTempDir('nixie-tag-images').path;
  const binPath = join(folder, 'bin');
  const tagsPath = join(folder, 'tags');
  const callsPath = join(folder, 'calls');

  mkdirSync(binPath);
  mkdirSync(tagsPath);

  // A docker over a registry of files, one per tag, that holds the digest the tag names.
  writeFileSync(
    join(binPath, 'docker'),
    [
      '#!/usr/bin/env bash',
      'file() { echo "$TAGS/$(tr / _ <<< "$1")"; }',
      'if [[ $3 == inspect ]]; then',
      '  if [[ -n $REGISTRY_DOWN ]]; then echo "ERROR: 503 from the registry" >&2; exit 1; fi',
      '  if [[ -n $IMAGE_BROKEN ]]; then echo "ERROR: $4: content sha256:e: not found" >&2; exit 1; fi',
      '  if [[ ! -f $(file "$4") ]]; then echo "ERROR: $4: not found" >&2; exit 1; fi',
      '  printf \'{"digest":"%s"}\' "$(cat "$(file "$4")")"; exit 0',
      'fi',
      'echo "$6" >> "$CALLS"',
      'printf "%s" "$(cut -d@ -f2 <<< "$7")" > "$(file "$6")"',
      '',
    ].join('\n'),
  );

  chmodSync(join(binPath, 'docker'), 0o755);

  const digests = {
    code: `sha256:${'c'.repeat(64)}`,
    computer: `sha256:${'f'.repeat(64)}`,
    draw: `sha256:${'e'.repeat(64)}`,
    backup: `sha256:${'b'.repeat(64)}`,
    nixie: `sha256:${'a'.repeat(64)}`,
  };

  return {
    digests,
    writeTag: (tag: string, digest: string) => {
      writeFileSync(join(tagsPath, tag.replaceAll('/', '_')), digest);
    },
    readTagged: () =>
      existsSync(callsPath) ? readFileSync(callsPath, 'utf8').trim().split('\n') : [],
    tag: (env: Readonly<Record<string, string>> = {}) =>
      run([process.execPath, join(import.meta.dir, 'tag-images.ts')], {
        env: {
          PATH: `${binPath}:${process.env['PATH'] ?? ''}`,
          TAGS: tagsPath,
          CALLS: callsPath,
          VERSION: '1.2.3',
          CODE: `r/nixie-code@${digests.code}`,
          COMPUTER: `r/nixie-computer@${digests.computer}`,
          DRAW: `r/nixie-draw@${digests.draw}`,
          BACKUP: `r/nixie-backup@${digests.backup}`,
          NIXIE: `r/nixie@${digests.nixie}`,
          ...env,
        },
      }),
  };
}

test('it tags the sandbox images, then the backup image, and nixie last', async () => {
  const ctx = setupTest();

  const result = await ctx.tag();

  expect({ exitCode: result.exitCode, tagged: ctx.readTagged() }).toStrictEqual({
    exitCode: 0,
    tagged: [
      'r/nixie-code:1.2.3',
      'r/nixie-computer:1.2.3',
      'r/nixie-draw:1.2.3',
      'r/nixie-backup:1.2.3',
      'r/nixie:1.2.3',
    ],
  });
});

test('it tags nothing when one tag already names another digest', async () => {
  const ctx = setupTest();

  ctx.writeTag('r/nixie:1.2.3', `sha256:${'d'.repeat(64)}`);

  const result = await ctx.tag();

  expect({ exitCode: result.exitCode, tagged: ctx.readTagged() }).toStrictEqual({
    exitCode: 1,
    tagged: [],
  });

  expect(result.stderr).toContain('r/nixie:1.2.3 already names sha256:dddd');
});

test('it finishes a release that an earlier attempt tagged in part', async () => {
  const ctx = setupTest();

  ctx.writeTag('r/nixie-code:1.2.3', ctx.digests.code);

  const result = await ctx.tag();

  expect({ exitCode: result.exitCode, tagged: ctx.readTagged() }).toStrictEqual({
    exitCode: 0,
    tagged: [
      'r/nixie-computer:1.2.3',
      'r/nixie-draw:1.2.3',
      'r/nixie-backup:1.2.3',
      'r/nixie:1.2.3',
    ],
  });
});

test('it tags nothing when every tag already names the right digest', async () => {
  const ctx = setupTest();

  ctx.writeTag('r/nixie-code:1.2.3', ctx.digests.code);
  ctx.writeTag('r/nixie-computer:1.2.3', ctx.digests.computer);
  ctx.writeTag('r/nixie-draw:1.2.3', ctx.digests.draw);
  ctx.writeTag('r/nixie-backup:1.2.3', ctx.digests.backup);
  ctx.writeTag('r/nixie:1.2.3', ctx.digests.nixie);

  const result = await ctx.tag();

  expect({ exitCode: result.exitCode, tagged: ctx.readTagged() }).toStrictEqual({
    exitCode: 0,
    tagged: [],
  });
});

test.each([
  ['the registry does not answer', 'REGISTRY_DOWN'],
  ['a tag names an image that is missing in part', 'IMAGE_BROKEN'],
])('it tags nothing while %s', async (_name, failure) => {
  const ctx = setupTest();

  const result = await ctx.tag({ [failure]: 'yes' });

  expect({ exitCode: result.exitCode, tagged: ctx.readTagged() }).toStrictEqual({
    exitCode: 1,
    tagged: [],
  });
});

test.each(['VERSION', 'CODE', 'COMPUTER', 'DRAW', 'BACKUP', 'NIXIE'])(
  'it tags nothing when the step leaves out %s',
  async (name) => {
    const ctx = setupTest();

    const result = await ctx.tag({ [name]: '' });

    expect({ exitCode: result.exitCode, tagged: ctx.readTagged() }).toStrictEqual({
      exitCode: 1,
      tagged: [],
    });
  },
);
