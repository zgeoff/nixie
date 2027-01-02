import type { Kysely } from 'kysely';

export async function addListenerOrigin(db: Kysely<unknown>) {
  await db.schema.alterTable('recordings_listener').addColumn('action_id', 'text').execute();
  await db.schema.alterTable('recordings_listener').addColumn('event_id', 'text').execute();
}
