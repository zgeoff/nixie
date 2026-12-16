import type { Sql } from '@heynixie/storage';
import { getRowField } from '../log/get-row-field.ts';

export interface LedgerEntry {
  readonly owner: string;
  readonly name: string;
  readonly kinds: readonly string[];
}

// Every projection the log has ever rebuilt, with the kinds it read at its last rebuild.
export function readProjectionLedger(sql: Sql): LedgerEntry[] {
  return sql
    .all('SELECT owner, name, kinds FROM events_projections ORDER BY owner, name')
    .map((row) => ({
      owner: getRowField(row, 'owner', 'text'),
      name: getRowField(row, 'name', 'text'),
      kinds: parseKinds(getRowField(row, 'kinds', 'text')),
    }));
}

function parseKinds(text: string): string[] {
  const parsed: unknown = JSON.parse(text);

  if (!Array.isArray(parsed)) {
    throw new TypeError('a projection ledger row holds kinds that are not a list');
  }

  return Array.from(parsed, (kind: unknown) => kind).filter(
    (kind): kind is string => typeof kind === 'string',
  );
}
