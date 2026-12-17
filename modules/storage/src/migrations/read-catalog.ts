import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readRowString } from '../rows/read-row-string.ts';
import type { CatalogEntry } from '../types.ts';

// Every schema object outside the engine's own and storage's own ledger, in name order.
export async function readCatalog(db: Kysely<unknown>): Promise<CatalogEntry[]> {
  const result = await sql`
    select type, name, tbl_name as "table", coalesce(sql, '') as definition
    from sqlite_schema
    where name not like 'sqlite\\_%' escape '\\' and name not like 'storage\\_%' escape '\\'
    order by type, name`.execute(db);

  return result.rows.map((row) => ({
    type: readRowString(row, 'type') ?? '',
    name: readRowString(row, 'name') ?? '',
    table: readRowString(row, 'table') ?? '',
    definition: readRowString(row, 'definition') ?? '',
  }));
}
