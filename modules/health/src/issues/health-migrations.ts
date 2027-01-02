import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const HEALTH_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-health-issues',
    up: async (db) => {
      await sql`CREATE TABLE health_issues (
        issue_id TEXT PRIMARY KEY,
        part TEXT NOT NULL,
        issue_key TEXT NOT NULL,
        text TEXT NOT NULL,
        needs_user INTEGER NOT NULL CHECK (needs_user IN (0, 1)),
        thread_id TEXT,
        opened_at_ms INTEGER NOT NULL,
        reworded_at_ms INTEGER,
        UNIQUE (part, issue_key)) STRICT`.execute(db);
    },
  },
];
