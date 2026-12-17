import type { TableNames } from '../types.ts';

export function buildTableNames(owner: string, type: string): TableNames {
  const prefix = `${owner}_${type}`;

  return {
    items: `${prefix}_items`,
    versions: `${prefix}_versions`,
    changes: `${prefix}_changes`,
    flags: `${prefix}_flags`,
  };
}
