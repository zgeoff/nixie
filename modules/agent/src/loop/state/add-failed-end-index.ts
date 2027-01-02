import { sql } from 'kysely';
import type { Kysely } from 'kysely';

// Health looks for the turns that gave up at each check, and they are few among years of records.
export async function addFailedEndIndex(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE INDEX agent_records_failed_end ON agent_records (thread_id, seq)
    WHERE kind = 'agent.turn-ended' AND json_extract(clear_json, '$.outcome') = 'failed'`.execute(
    db,
  );
}
