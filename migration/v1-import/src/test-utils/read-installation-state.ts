import { openSqliteStore } from '@heynixie/store-sqlite';

// What the target file holds after an interrupted import: nothing usable, a staged installation,
// or an active one.
export function readInstallationState(path: string): 'none' | 'staged' | 'active' | 'unopenable' {
  const opened = openSqliteStore(path);

  if (opened.kind !== 'opened') {
    return 'unopenable';
  }

  try {
    return opened.store.transaction((sql) => {
      const hasTable = sql.get(
        "select name from sqlite_master where type = 'table' and name = 'core_installation'",
      );

      const row =
        hasTable === undefined
          ? undefined
          : sql.get('select activated_at_ms from core_installation');

      if (row === undefined) {
        return 'none';
      }

      return row['activated_at_ms'] === null ? 'staged' : 'active';
    });
  } finally {
    opened.store.close();
  }
}
