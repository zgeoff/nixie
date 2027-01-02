import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const THREADS_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-threads',
    up: async (db) => {
      await sql`CREATE TABLE threads_threads (
        thread_id TEXT PRIMARY KEY,
        feature TEXT NOT NULL,
        kind TEXT NOT NULL,
        cause TEXT NOT NULL,
        started_by TEXT,
        withheld TEXT NOT NULL,
        inherited_uses TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('open', 'ended')),
        run_type TEXT,
        run_id TEXT,
        operations TEXT,
        only_uses TEXT NOT NULL,
        epoch INTEGER NOT NULL,
        is_stepping INTEGER NOT NULL,
        is_interrupted INTEGER NOT NULL,
        next_at_ms INTEGER,
        wakes_in_row INTEGER NOT NULL,
        wakes_in_row_from TEXT,
        woken_by TEXT,
        is_turn_open INTEGER NOT NULL DEFAULT 0,
        followed TEXT,
        is_turn_full INTEGER NOT NULL DEFAULT 0,
        opened_at_ms INTEGER NOT NULL DEFAULT 0,
        has_user_input INTEGER NOT NULL DEFAULT 0
      ) STRICT`.execute(db);

      await sql`CREATE TABLE threads_messages (
        message_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        thread_id TEXT NOT NULL,
        type TEXT NOT NULL,
        sender TEXT NOT NULL,
        sender_key TEXT NOT NULL,
        from_kind TEXT NOT NULL,
        from_id TEXT NOT NULL,
        from_action_id TEXT,
        wakes INTEGER NOT NULL,
        wakes_at_ms INTEGER NOT NULL,
        wakes_in_row INTEGER NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('held', 'unread', 'taken', 'dropped', 'shown')),
        action_id TEXT,
        at_ms INTEGER NOT NULL,
        is_forgotten INTEGER NOT NULL,
        about_thread_id TEXT,
        delivered_wake INTEGER NOT NULL DEFAULT 0,
        wake_limit_reached INTEGER NOT NULL DEFAULT 0,
        wake_chain TEXT,
        UNIQUE (thread_id, sender, sender_key)
      ) STRICT`.execute(db);

      await sql`CREATE TABLE threads_awaited (action_id TEXT PRIMARY KEY) STRICT`.execute(db);

      await sql`CREATE INDEX threads_messages_unread ON threads_messages (thread_id, state)`.execute(
        db,
      );

      await sql`CREATE TABLE threads_heard (
        wait_id TEXT NOT NULL,
        key_digest TEXT NOT NULL,
        PRIMARY KEY (wait_id, key_digest)
      ) STRICT`.execute(db);

      await sql`CREATE TABLE threads_restored (
        copy_id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL,
        copied_at_ms INTEGER NOT NULL,
        threads TEXT NOT NULL
      ) STRICT`.execute(db);

      await sql`CREATE TABLE threads_waits (
        wait_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        owner TEXT NOT NULL CHECK (owner IN ('asker', 'thread')),
        feature TEXT NOT NULL,
        key TEXT NOT NULL,
        thread_id TEXT,
        trigger_name TEXT NOT NULL,
        kind TEXT NOT NULL,
        operations TEXT,
        ceiling_kind TEXT,
        ceiling_withheld TEXT NOT NULL,
        only_uses TEXT NOT NULL,
        cause TEXT NOT NULL,
        since_ms INTEGER NOT NULL,
        until_ms INTEGER,
        window_ms INTEGER NOT NULL,
        last_wake_at_ms INTEGER,
        gone_since_ms INTEGER,
        broken TEXT CHECK (broken IN ('match', 'source-gone', 'refused', 'missed')),
        is_forgotten INTEGER NOT NULL,
        last_wake_set_at_ms INTEGER,
        target_id TEXT,
        agent_id TEXT,
        set_by TEXT
      ) STRICT`.execute(db);

      await sql`CREATE INDEX threads_waits_trigger ON threads_waits (trigger_name)`.execute(db);
      await sql`CREATE INDEX threads_waits_key ON threads_waits (owner, feature, key)`.execute(db);
      await sql`CREATE INDEX threads_waits_thread ON threads_waits (thread_id)`.execute(db);

      await sql`CREATE TABLE threads_zones (
        seq INTEGER PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        zone TEXT NOT NULL
      ) STRICT`.execute(db);
    },
  },
  {
    name: 'bind-thread-worker',
    up: async (db) => {
      await db.schema.alterTable('threads_threads').addColumn('assignment', 'text').execute();
    },
  },
  {
    name: 'drop-unread-columns',
    up: async (db) => {
      await sql`ALTER TABLE threads_threads DROP COLUMN operations`.execute(db);
      await sql`ALTER TABLE threads_threads DROP COLUMN withheld`.execute(db);
      await sql`ALTER TABLE threads_threads DROP COLUMN inherited_uses`.execute(db);
      await sql`ALTER TABLE threads_threads DROP COLUMN only_uses`.execute(db);
      await sql`ALTER TABLE threads_messages DROP COLUMN about_thread_id`.execute(db);
      await sql`ALTER TABLE threads_waits DROP COLUMN operations`.execute(db);
      await sql`ALTER TABLE threads_waits DROP COLUMN ceiling_withheld`.execute(db);
    },
  },
];
