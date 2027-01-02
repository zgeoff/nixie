import type { Kysely } from 'kysely';

export async function addSpeechAccount(db: Kysely<unknown>) {
  await db.schema.alterTable('calls_speech').addColumn('event_id', 'text').execute();

  for (const column of ['connection_id', 'grant_id', 'provider', 'origin', 'summary_reason']) {
    await db.schema.alterTable('calls_calls').addColumn(column, 'text').execute();
  }
}
