import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { $ } from 'bun';
import { collectHeavyReasons } from './collect-heavy-reasons.ts';
import { collectStarterNames } from './collect-starter-names.ts';
import { isUnitTestPath } from './is-unit-test-path.ts';

// The helper files that a unit test calls to start what it tests.
const helperPattern = /(?:^|\/)(?:test-utils|mocks)\//u;

// Reads each unit test file of the repo and returns the reasons it is heavy, keyed by its path. A
// file with no reason is a light unit test.
export async function readUnitTestReasons(
  repoRoot: string,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const listed = await $`git ls-files -z '*.ts' '*.tsx'`.cwd(repoRoot).text();

  const paths = listed.split('\0').filter((path) => path !== '');

  const helperPaths = paths.filter(
    (path) =>
      helperPattern.test(path) &&
      !path.includes('.test.') &&
      !path.startsWith('research/') &&
      !path.startsWith('docs/'),
  );

  const helpers = await Promise.all(
    helperPaths.map(async (path) => ({
      path,
      source: await readFile(join(repoRoot, path), 'utf8'),
    })),
  );

  const starterNames = collectStarterNames(helpers);

  const entries = await Promise.all(
    paths
      .filter((path) => isUnitTestPath(path))
      .map(async (path) => {
        const source = await readFile(join(repoRoot, path), 'utf8');

        return [path, collectHeavyReasons(source, starterNames)] as const;
      }),
  );

  return new Map(entries);
}
