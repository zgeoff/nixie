import { readFileSync } from 'node:fs';
import { $ } from 'bun';
import { collectReleaseChanges } from './collect-release-changes.ts';
import type { ReleaseChanges } from './collect-release-changes.ts';
import { parseShippedCommit } from './parse-shipped-commit.ts';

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

  const last = await readLastRelease(tag);
  const revisions = await $`git show ${`${last.revision}:${revisionsPath}`}`.text();
  const configSchema = await $`git show ${`${last.revision}:${configSchemaPath}`}`.text();

  return collectReleaseChanges(now, { tag: last.tag, revisions, configSchema });
}

interface LastRelease {
  readonly tag: string;
  readonly revision: string;
}

// A version ships when its release holds release.json, from a commit that can be later than its tag.
// In a rehearsal, and in the first release that ships, no earlier version has that file, so the
// nearest earlier tag stands in. A release.json that is malformed throws, and gets no stand-in.
async function readLastRelease(tag: string): Promise<LastRelease> {
  const nearest = await readNearestTag(tag, []);

  if (nearest === undefined) {
    throw new Error(`no release tag comes before ${tag}, so there is nothing to compare it with`);
  }

  const skipped: string[] = [];
  let candidate: string | undefined = nearest;

  while (candidate !== undefined) {
    const shipped = await probeShipped(candidate);

    if (shipped) {
      const revision = await readShippedCommit(candidate);

      return { tag: candidate, revision };
    }

    skipped.push(candidate);

    candidate = await readNearestTag(tag, skipped);
  }

  return { tag: nearest, revision: `refs/tags/${nearest}` };
}

async function readNearestTag(
  tag: string,
  skipped: readonly string[],
): Promise<string | undefined> {
  const excluded = skipped.map((name) => `--exclude=${name}`);

  // each lookup starts from the same commit, because one that starts from a skipped tag misses the
  // tags of a branch merged after it; with --always, git prints a commit ID when no tag is left
  const described =
    await $`git describe --tags --always --abbrev=0 --match ${'v*'} ${excluded} ${`refs/tags/${tag}^`}`.text();

  const found = described.trim();

  return found.startsWith('v') ? found : undefined;
}

async function probeShipped(tag: string): Promise<boolean> {
  const viewed =
    await $`gh release view ${tag} --json assets --jq ${'.assets[] | select(.state == "uploaded") | .name'}`
      .nothrow()
      .quiet();

  if (viewed.exitCode === 0) {
    return viewed.stdout.toString().split('\n').includes('release.json');
  }

  const said = viewed.stderr.toString().trim();

  if (said === 'release not found') {
    return false;
  }

  throw new Error(`gh could not read the release ${tag}: ${said}`);
}

async function readShippedCommit(tag: string): Promise<string> {
  const text = await $`gh release download ${tag} --pattern release.json --output -`.text();

  const commit = parseShippedCommit(text, tag);

  const afterTag = await $`git merge-base --is-ancestor ${`refs/tags/${tag}`} ${commit}`
    .nothrow()
    .quiet();

  const beforeNow = await $`git merge-base --is-ancestor ${commit} HEAD`.nothrow().quiet();

  if (afterTag.exitCode !== 0 || beforeNow.exitCode !== 0) {
    throw new Error(
      `release.json of ${tag} names commit ${commit}, which isn't between that tag and this checkout`,
    );
  }

  return commit;
}
