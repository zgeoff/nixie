import { parseOptionalInteger, toRow } from './parse-record-row.ts';
import type { V1Database } from './types.ts';

// v1's schema version, read before any other table, so a source at another version refuses as
// unsupported rather than as damaged. Null when the source has no version row.
export function readV1SchemaVersion(nixie: V1Database): number | null {
  const table = nixie.get(
    "select name from sqlite_master where type = 'table' and name = 'schema_version'",
  );

  if (table === undefined || table === null) {
    return null;
  }

  const row = nixie.get('select version from schema_version where id = 1');

  return row === undefined || row === null
    ? null
    : parseOptionalInteger(toRow(row, 'schema_version'), 'version');
}
