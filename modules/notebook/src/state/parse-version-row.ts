import type { SqlRow } from '@heynixie/core';
import type { VersionRow } from '../types.ts';
import { parseColumn } from './parse-column.ts';

const TABLE = 'notebook_versions';

export function parseVersionRow(row: SqlRow): VersionRow {
  return {
    note_id: parseColumn(row, TABLE, 'note_id', 'text'),
    version: parseColumn(row, TABLE, 'version', 'integer'),
    event_id: parseColumn(row, TABLE, 'event_id', 'text'),
    at_ms: parseColumn(row, TABLE, 'at_ms', 'integer'),
    actor_id: parseColumn(row, TABLE, 'actor_id', 'text'),
    is_private: parseColumn(row, TABLE, 'is_private', 'integer'),
    copied_from: parseColumn(row, TABLE, 'copied_from', 'text?'),
  };
}
