import { buildMigrations } from '../migration/build-migrations';
import { migrationFiles } from '../migrations';
import type { BuildSchema } from '../types';

export const nixieSchema: BuildSchema = {
  migrations: buildMigrations(migrationFiles),
  oldestReader: 119,
};
