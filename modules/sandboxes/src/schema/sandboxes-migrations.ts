import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const SANDBOXES_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-sandboxes',
    up: async (db) => {
      await sql`CREATE TABLE sandboxes_sandboxes (
        sandbox_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        key TEXT,
        state TEXT NOT NULL,
        spec TEXT NOT NULL,
        matters INTEGER NOT NULL,
        is_awake INTEGER NOT NULL,
        slept_at_ms INTEGER
      ) STRICT`.execute(db);

      // One sandbox stands for a key, however a crash cut its replacement.
      await sql`CREATE UNIQUE INDEX sandboxes_ready ON sandboxes_sandboxes (kind, key)
        WHERE state = 'ready' AND key IS NOT NULL`.execute(db);
    },
  },
];
