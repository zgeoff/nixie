import { readFileSync } from 'node:fs';
import { $ } from 'bun';
import { collectReleaseChanges } from './collect-release-changes.ts';
import type { ReleaseChanges } from './collect-release-changes.ts';

const revisionsPath = 'apps/nixie/src/schema/revisions.txt';

export const configSchemaPath = 'apps/nixie/config.schema.json';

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

  const parent = `refs/tags/${tag}^`;

  const described = await $`git describe --tags --abbrev=0 --match ${'v*'} ${parent}`.text();

  const last = described.trim();
  const previous = `refs/tags/${last}`;

  const revisions = await $`git show ${`${previous}:${revisionsPath}`}`.text();
  const configSchema = await $`git show ${`${previous}:${configSchemaPath}`}`.text();

  return collectReleaseChanges(now, { tag: last, revisions, configSchema });
}
