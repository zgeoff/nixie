import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export async function removeCopyMark(db: Kysely<unknown>): Promise<void> {
  await sql`drop table if exists storage_copy`.execute(db);
}
