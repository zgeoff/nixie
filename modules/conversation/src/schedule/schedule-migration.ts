import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const SCHEDULE_MIGRATION: Migration = {
  name: 'create-scheduled-threads',
  up: async (db) => {
    await sql`CREATE TABLE conversation_schedules (
      schedule_id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      content_event_id TEXT NOT NULL,
      set_seq INTEGER NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('scheduled', 'held', 'opened', 'cancelled')),
      reason TEXT
    ) STRICT`.execute(db);

    await sql`CREATE INDEX conversation_schedules_order ON conversation_schedules (set_seq)`.execute(
      db,
    );

    await sql`CREATE INDEX conversation_schedules_agent ON conversation_schedules (agent_id, state)`.execute(
      db,
    );
  },
};
