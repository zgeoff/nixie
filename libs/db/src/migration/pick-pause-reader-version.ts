import { pauseMigrationVersion } from './pause-migration-version';
import { spendMigrationVersion } from './spend-migration-version';

// The oldest release that may still read the database while a pause of this cause stands. A pause
// by the spending stop holds it closed to the release before the stop's tables.
export function pickPauseReaderVersion(cause: string): number {
  return cause === 'spending' ? spendMigrationVersion : pauseMigrationVersion;
}
