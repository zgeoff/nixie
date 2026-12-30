import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const ORDINARY_SHARES_MIGRATION: Migration = {
  name: 'create-ordinary-membership-shares',
  up: async (db) => {
    await sql`CREATE TABLE conversation_shares (
      membership_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      PRIMARY KEY (membership_id, message_id)
    ) STRICT`.execute(db);
  },
};
