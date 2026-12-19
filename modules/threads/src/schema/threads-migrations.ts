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
        state TEXT NOT NULL,
        run_type TEXT,
        run_id TEXT,
        operations TEXT,
        only_uses TEXT NOT NULL,
        epoch INTEGER NOT NULL,
        is_stepping INTEGER NOT NULL,
        is_interrupted INTEGER NOT NULL,
        next_at_ms INTEGER,
        exchange INTEGER NOT NULL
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
        asks INTEGER NOT NULL,
        answers TEXT,
        is_answered INTEGER NOT NULL,
        exchange INTEGER NOT NULL,
        state TEXT NOT NULL,
        action_id TEXT,
        at_ms INTEGER NOT NULL,
        copies TEXT NOT NULL,
        is_forgotten INTEGER NOT NULL,
        UNIQUE (thread_id, sender, sender_key)
      ) STRICT`.execute(db);

      await sql`CREATE TABLE threads_awaited (action_id TEXT PRIMARY KEY) STRICT`.execute(db);

      await sql`CREATE INDEX threads_messages_unread ON threads_messages (thread_id, state)`.execute(
        db,
      );
    },
  },
  {
    name: 'create-rules',
    up: async (db) => {
      await sql`CREATE TABLE threads_rules (
        rule_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        source TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        since_ms INTEGER NOT NULL,
        until_ms INTEGER,
        window_ms INTEGER NOT NULL,
        last_wake_at_ms INTEGER
      ) STRICT`.execute(db);
    },
  },
  {
    name: 'create-waits',
    up: async (db) => {
      await sql`CREATE TABLE threads_waits (
        wait_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        feature TEXT NOT NULL,
        key TEXT NOT NULL,
        trigger_name TEXT NOT NULL,
        caller_kind TEXT NOT NULL,
        since_ms INTEGER NOT NULL,
        until_ms INTEGER,
        window_ms INTEGER NOT NULL,
        last_wake_at_ms INTEGER,
        UNIQUE (feature, key)
      ) STRICT`.execute(db);
    },
  },
];
