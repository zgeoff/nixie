import type { LogTables } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';

export const callTermsSchema = z.object({
  provider: z.string(),
  model: z.string(),
  voice: z.string(),
  pricePerMinuteMicros: z.int().positive(),
});

// Old calls have no pinned rate and keep the legacy definition lookup.
export async function readCallTerms(db: Kysely<unknown>, callID: string) {
  const row = await db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('payload')
    .where('kind', '=', 'call.started')
    .where(sql`json_extract(payload,'$.callID')`, '=', callID)
    .orderBy('sequence', 'desc')
    .limit(1)
    .executeTakeFirst();

  return row
    ? z.object({ terms: callTermsSchema.optional() }).parse(JSON.parse(row.payload)).terms
    : undefined;
}
