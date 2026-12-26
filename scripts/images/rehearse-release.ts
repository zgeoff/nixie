import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';

const VERSION = '0.0.0-rehearsal';
const releasePath = join(import.meta.dir, '../release');

// Takes the images through the release's own scripts, on the registry that holds them, and publishes
// nothing: a stand-in for gh keeps each upload in a folder. It fails when a script does, or when
// release.json names an image that its tag doesn't lead to.
async function runCLI(): Promise<void> {
  const folder = mkdtempSync(join(getStepEnv(process.env, 'RUNNER_TEMP'), 'rehearsal-'));
  const binPath = join(folder, 'bin');
  const assetsPath = join(folder, 'assets');

  mkdirSync(binPath);
  mkdirSync(assetsPath);

  // it says that the release holds no text and no asset yet
  writeFileSync(
    join(binPath, 'gh'),
    '#!/usr/bin/env bash\n[[ $2 == view ]] || cp "$4" "$ASSETS/"\n',
  );

  chmodSync(join(binPath, 'gh'), 0o755);

  const env = {
    ...process.env,
    PATH: `${binPath}:${getStepEnv(process.env, 'PATH')}`,
    ASSETS: assetsPath,
    VERSION,
    SHA: getStepEnv(process.env, 'GITHUB_SHA'),
    TAG: await readNewestTag(),
  };

  // the second time is a release that runs again, which finds every tag in place
  await $`bun ${join(releasePath, 'tag-images.ts')}`.env(env);
  await $`bun ${join(releasePath, 'tag-images.ts')}`.env(env);
  await $`bun ${join(releasePath, 'check-public-pulls.ts')}`.env(env);
  await $`bun ${join(releasePath, 'write-release-notes.ts')}`.env(env);
  await $`bun ${join(releasePath, 'publish-release-json.ts')}`.env(env);

  const release: unknown = await Bun.file(join(assetsPath, 'release.json')).json();

  for (const image of collectImages(release)) {
    const [tag = '', digest] = image.split('@');

    const named =
      await $`docker buildx imagetools inspect ${tag} --format ${'{{.Manifest.Digest}}'}`.text();

    if (named.trim() !== digest) {
      throw new Error(`release.json names ${image}, but ${tag} names ${named.trim()}`);
    }
  }
}

// The changes of a release count from the one before its tag, and the rehearsal makes no tag, so it
// borrows the newest.
async function readNewestTag(): Promise<string> {
  const tags = await $`git tag --list ${'v*'} --sort=-v:refname`.text();

  const [newest = ''] = tags.split('\n');

  if (newest === '') {
    throw new Error('this checkout holds no release tag; check out with fetch-depth: 0');
  }

  return newest;
}

function collectImages(release: unknown): readonly string[] {
  const images = isRecord(release) ? release['images'] : undefined;

  if (!isRecord(images)) {
    throw new TypeError('release.json names no images');
  }

  return Object.values(images).map(String);
}

if (import.meta.main) {
  await runCLI();
}
