import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { COPY_MARK_TABLE } from './constants.ts';

export async function removeCopyMark(db: Kysely<unknown>): Promise<void> {
  await sql`drop table if exists ${sql.table(COPY_MARK_TABLE)}`.execute(db);
}
