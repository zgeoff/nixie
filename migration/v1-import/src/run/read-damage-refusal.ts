import { isJsonObject } from '../history/build-history-imports.ts';
import type { Refusal } from '../types.ts';
import { describeError } from './refuse.ts';
import type { V1Copies } from './types.ts';

// Runs SQLite's quick integrity check on both private copies.
export function readDamageRefusal(databases: V1Copies): Refusal | null {
  const named = [
    ['nixie.db', databases.nixie],
    ['keys.db', databases.keys],
  ] as const;

  for (const [name, database] of named) {
    try {
      const problems = database.all('pragma quick_check').filter((row) => !isQuickCheckOK(row));

      if (problems.length > 0) {
        return {
          code: 'source-damaged',
          detail: `${name} fails SQLite's integrity check; restore it from a backup`,
        };
      }
    } catch (error) {
      return {
        code: 'source-damaged',
        detail: `${name} does not open as SQLite: ${describeError(error)}`,
      };
    }
  }

  return null;
}

function isQuickCheckOK(row: unknown): boolean {
  return isJsonObject(row) && row['quick_check'] === 'ok';
}
