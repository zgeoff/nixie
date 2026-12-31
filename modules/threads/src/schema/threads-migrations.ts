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
        woken_by TEXT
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
        copies TEXT NOT NULL,
        is_forgotten INTEGER NOT NULL,
        UNIQUE (thread_id, sender, sender_key)
      ) STRICT`.execute(db);

      await sql`CREATE TABLE threads_awaited (action_id TEXT PRIMARY KEY) STRICT`.execute(db);

      await sql`CREATE INDEX threads_messages_unread ON threads_messages (thread_id, state)`.execute(
        db,
      );

      await sql`CREATE TABLE threads_waits (
        wait_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        set_seq INTEGER NOT NULL,
        feature TEXT NOT NULL,
        key TEXT NOT NULL,
        trigger_name TEXT NOT NULL,
        kind TEXT NOT NULL,
        operations TEXT,
        ceiling_kind TEXT,
        ceiling_withheld TEXT NOT NULL,
        cause TEXT NOT NULL,
        since_ms INTEGER NOT NULL,
        until_ms INTEGER,
        window_ms INTEGER NOT NULL,
        last_wake_at_ms INTEGER,
        gone_since_ms INTEGER,
        broken TEXT CHECK (broken IN ('match', 'source-gone', 'refused', 'missed')),
        is_forgotten INTEGER NOT NULL,
        UNIQUE (feature, key)
      ) STRICT`.execute(db);

      await sql`CREATE INDEX threads_waits_trigger ON threads_waits (trigger_name)`.execute(db);

      await sql`CREATE TABLE threads_heard (
        wait_id TEXT NOT NULL,
        key_digest TEXT NOT NULL,
        PRIMARY KEY (wait_id, key_digest)
      ) STRICT`.execute(db);

      await sql`CREATE TABLE threads_waits_ended (wait_id TEXT PRIMARY KEY) STRICT`.execute(db);
    },
  },
  {
    // The projection's new version fills each column at the next start.
    name: 'add-turns-limits-and-restores',
    up: async (db) => {
      await sql`ALTER TABLE threads_threads ADD COLUMN is_user_turn INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );

      await sql`ALTER TABLE threads_threads ADD COLUMN is_turn_open INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );

      await sql`ALTER TABLE threads_threads ADD COLUMN max_actions TEXT NOT NULL DEFAULT '{}'`.execute(
        db,
      );

      await sql`ALTER TABLE threads_threads ADD COLUMN followed TEXT`.execute(db);

      await sql`CREATE TABLE threads_counted (
        run_type TEXT NOT NULL,
        run_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        key_digest TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('taken', 'kept')),
        PRIMARY KEY (run_type, run_id, operation, key_digest)
      ) STRICT`.execute(db);

      await sql`CREATE TABLE threads_restored (
        copy_id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL,
        copied_at_ms INTEGER NOT NULL,
        threads TEXT NOT NULL
      ) STRICT`.execute(db);
    },
  },
  {
    // The projection's new version fills the table at the next start. SQLite can't drop a UNIQUE, and
    // a wait past its end stays beside the next one under its key.
    name: 'keep-ended-waits',
    up: async (db) => {
      await sql`DROP TABLE threads_waits`.execute(db);

      await sql`CREATE TABLE threads_waits (
        wait_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        set_seq INTEGER NOT NULL,
        owner TEXT NOT NULL CHECK (owner IN ('waiter', 'asker', 'thread')),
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
        is_forgotten INTEGER NOT NULL
      ) STRICT`.execute(db);

      await sql`CREATE INDEX threads_waits_trigger ON threads_waits (trigger_name)`.execute(db);
      await sql`CREATE INDEX threads_waits_key ON threads_waits (owner, feature, key)`.execute(db);
      await sql`CREATE INDEX threads_waits_thread ON threads_waits (thread_id)`.execute(db);
    },
  },
  {
    // The new projection fills the table at the next start.
    name: 'keep-message-zones',
    up: async (db) => {
      await sql`CREATE TABLE threads_zones (
        seq INTEGER PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        zone TEXT NOT NULL
      ) STRICT`.execute(db);
    },
  },
  {
    // The projection's new version fills it at the next start.
    name: 'add-full-turns',
    up: async (db) => {
      await sql`ALTER TABLE threads_threads ADD COLUMN is_turn_full INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );
    },
  },
  {
    name: 'add-opened-times',
    up: async (db) => {
      await sql`ALTER TABLE threads_threads ADD COLUMN opened_at_ms INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );
    },
  },
  {
    name: 'add-about-threads',
    up: async (db) => {
      await sql`ALTER TABLE threads_messages ADD COLUMN about_thread_id TEXT`.execute(db);
    },
  },
  {
    // The projection's new version fills it at the next start.
    name: 'add-wake-set-times',
    up: async (db) => {
      await sql`ALTER TABLE threads_waits ADD COLUMN last_wake_set_at_ms INTEGER`.execute(db);
    },
  },
  {
    name: 'drop-user-turns',
    up: async (db) => {
      await sql`ALTER TABLE threads_threads DROP COLUMN is_user_turn`.execute(db);
    },
  },
  {
    name: 'drop-message-copies',
    up: async (db) => {
      await db.schema.alterTable('threads_messages').dropColumn('copies').execute();
    },
  },
  {
    name: 'drop-wait-replay-markers',
    up: async (db) => {
      await db.schema.dropTable('threads_waits_ended').execute();
      await db.schema.alterTable('threads_waits').dropColumn('set_seq').execute();
    },
  },
  {
    name: 'keep-inbox-wakes',
    up: async (db) => {
      await sql`ALTER TABLE threads_threads ADD COLUMN has_user_input INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );

      await sql`ALTER TABLE threads_messages ADD COLUMN delivered_wake INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );

      await sql`ALTER TABLE threads_messages ADD COLUMN wake_limit_reached INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );

      await sql`ALTER TABLE threads_messages ADD COLUMN wake_chain TEXT`.execute(db);
    },
  },
  {
    name: 'keep-imported-trigger-brief',
    up: async (db) => {
      await sql`ALTER TABLE threads_waits ADD COLUMN imported_brief_id TEXT`.execute(db);
    },
  },
  {
    // The projection's new version fills them at the next start.
    name: 'keep-trigger-targets',
    up: async (db) => {
      await sql`ALTER TABLE threads_waits ADD COLUMN target_id TEXT`.execute(db);
      await sql`ALTER TABLE threads_waits ADD COLUMN agent_id TEXT`.execute(db);
      await sql`ALTER TABLE threads_waits ADD COLUMN set_by TEXT`.execute(db);
    },
  },
];
