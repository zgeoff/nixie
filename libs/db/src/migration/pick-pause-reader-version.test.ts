import { expect, test } from 'bun:test';
import { pauseMigrationVersion } from './pause-migration-version';
import { pickPauseReaderVersion } from './pick-pause-reader-version';
import { spendMigrationVersion } from './spend-migration-version';

test.each([
  { cause: 'spending', version: spendMigrationVersion },
  { cause: 'owner', version: pauseMigrationVersion },
  { cause: 'restore', version: pauseMigrationVersion },
])('it picks version $version for a $cause pause', (row) => {
  expect(pickPauseReaderVersion(row.cause)).toBe(row.version);
});
