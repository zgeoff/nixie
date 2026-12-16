import { migrate } from '@heynixie/storage';
import type { MigrationResult } from '@heynixie/storage';
import type { Schema, Sql, Store } from '../types.ts';

export type Finish<T> =
  | { readonly kind: 'commit'; readonly value: T }
  | { readonly kind: 'roll-back'; readonly value: T };

export type MigratedThen<T> =
  | { readonly kind: 'finished'; readonly value: T }
  | Extract<MigrationResult, { readonly kind: 'refused' }>;

// Migrates and finishes in one store transaction, so a failure or a refusal in finish also rolls
// back the schema and leaves the store as it was. migrate runs as exactly one store transaction,
// and finish runs at the end of it.
export function migrateThenFinish<T>(
  store: Store,
  schemas: readonly Schema[],
  atMs: number,
  finish: (sql: Sql) => Finish<T>,
): MigratedThen<T> {
  const finished: Finish<T>[] = [];

  const joined: Store = {
    ...store,
    transaction: (work) =>
      store.transaction((sql) => {
        const value = work(sql);
        const result = finish(sql);

        finished.push(result);

        if (result.kind === 'roll-back') {
          throw new RollBackError();
        }

        return value;
      }),
  };

  try {
    const migrated = migrate(joined, schemas, atMs);

    if (migrated.kind === 'refused') {
      return migrated;
    }
  } catch (error) {
    if (!(error instanceof RollBackError)) {
      throw error;
    }
  }

  const [result] = finished;

  if (finished.length !== 1 || result === undefined) {
    throw new Error('migrate ran other than one transaction, so core cannot finish inside it');
  }

  return { kind: 'finished', value: result.value };
}

// Carries a refusal out of the transaction so the store rolls back the migration with it.
class RollBackError extends Error {
  override readonly name = 'RollBackError';

  constructor() {
    super('finish refused, so the migration rolls back');
  }
}
