import { join } from 'node:path';
import { nixieSchema } from '@heynixie/db/migration';
import { $ } from 'bun';
import { readPreviousReleaseTag } from './read-previous-release-tag';

interface PreviousReleaseReadableOptions {
  readonly gitDir: string;
  readonly oldestReader: number;
}

const defaultOptions: PreviousReleaseReadableOptions = {
  gitDir: join(import.meta.dir, '..', '..', '..', '..'),
  oldestReader: nixieSchema.oldestReader,
};

// A numbered migration file, such as 0042-hives-migration.ts. The folder's index.ts and the tests
// are no migrations.
const migrationFilePattern = /\/\d{4}-[^/]+(?<!\.test)\.ts$/u;

// The previous release writes the schema version of its own migration count, and it opens data
// that this build migrated only when that version reaches this build's oldest reader. A suite that
// starts it on such data reads this to know whether that release starts or refuses.
export async function probePreviousReleaseReadable(
  options: PreviousReleaseReadableOptions = defaultOptions,
): Promise<boolean> {
  const tag = await readPreviousReleaseTag(options.gitDir);

  const listed = await $`git ls-tree --name-only ${tag} libs/db/src/migrations/`
    .cwd(options.gitDir)
    .text();

  const writes = listed.split('\n').filter((path) => migrationFilePattern.test(path)).length;

  return writes >= options.oldestReader;
}
