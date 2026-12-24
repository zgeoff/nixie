import type { Migration } from '@heynixie/kernel';
import type { SecretTableNames } from './types.ts';

export function buildSecretLocksMigration(type: string, names: SecretTableNames): Migration {
  return {
    name: `add-${type}-locks`,
    up: async (db) => {
      await db.schema.alterTable(names.current).addColumn('lock_id', 'text').execute();
    },
  };
}
