import { readFileSync } from 'node:fs';
import { $ } from 'bun';
import { collectReleaseChanges } from './collect-release-changes.ts';
import type { ReleaseChanges } from './collect-release-changes.ts';

const revisionsPath = 'apps/nixie/src/schema/revisions.txt';

export const configSchemaPath = 'apps/nixie/config.schema.json';

// Compares this commit with the release before the tag. A release of before this line of nixie holds
// neither file, so it counts as none.
export async function readReleaseChanges(tag: string): Promise<ReleaseChanges> {
  const now = {
    revisions: readFileSync(revisionsPath, 'utf8'),
    configSchema: readFileSync(configSchemaPath, 'utf8'),
  };

  const shallow = await $`git rev-parse --is-shallow-repository`.text();

  if (shallow.trim() === 'true') {
    throw new Error(
      'this checkout holds no history, so it would hide every change since the last release; check out with fetch-depth: 0',
    );
  }

  const tagged = await $`git rev-parse --verify --quiet ${`refs/tags/${tag}`}`.nothrow().quiet();

  if (tagged.exitCode !== 0) {
    throw new Error(
      `this checkout holds no tag ${tag}, so it can't find the release before it; fetch the tags`,
    );
  }

  const described = await $`git describe --tags --abbrev=0 --match ${'v*'} ${`${tag}^`}`
    .nothrow()
    .quiet();

  if (described.exitCode !== 0) {
    return collectReleaseChanges(now, null);
  }

  const last = described.stdout.toString().trim();

  const revisions = await readReleasedFile(last, revisionsPath);
  const configSchema = await readReleasedFile(last, configSchemaPath);

  if (revisions === null || configSchema === null) {
    return collectReleaseChanges(now, null);
  }

  return collectReleaseChanges(now, { tag: last, revisions, configSchema });
}

async function readReleasedFile(tag: string, path: string): Promise<string | null> {
  const shown = await $`git show ${`${tag}:${path}`}`.nothrow().quiet();

  return shown.exitCode === 0 ? shown.stdout.toString() : null;
}
