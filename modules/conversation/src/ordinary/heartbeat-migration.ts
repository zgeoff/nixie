import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const HEARTBEAT_MIGRATION: Migration = {
  name: 'add-thread-heartbeat',
  up: async (db) => {
    await sql`ALTER TABLE conversation_threads ADD COLUMN heartbeat_minutes INTEGER`.execute(db);
  },
};
