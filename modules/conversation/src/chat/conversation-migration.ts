import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const CONVERSATION_MIGRATION: Migration = {
  name: 'create-conversation',
  up: async (db) => {
    await sql`CREATE TABLE conversation_quiet (
      wait_id TEXT PRIMARY KEY,
      timer_key TEXT NOT NULL,
      after_ms INTEGER NOT NULL DEFAULT 0
    ) STRICT`.execute(db);

    await sql`CREATE TABLE conversation_stopped (send_id TEXT PRIMARY KEY) STRICT`.execute(db);

    await sql`CREATE TABLE conversation_threads (
      thread_id TEXT PRIMARY KEY,
      membership_version INTEGER NOT NULL,
      opening_id TEXT,
      changed_seq INTEGER NOT NULL,
      heartbeat_minutes INTEGER
    ) STRICT`.execute(db);

    await sql`CREATE TABLE conversation_participants (
      membership_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      inbox_id TEXT NOT NULL UNIQUE,
      agent_id TEXT NOT NULL,
      model TEXT,
      left_seq INTEGER
    ) STRICT`.execute(db);

    await sql`CREATE UNIQUE INDEX conversation_active_agent
      ON conversation_participants (thread_id, agent_id) WHERE left_seq IS NULL`.execute(db);

    await sql`CREATE TABLE conversation_messages (
      message_id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      at_ms INTEGER NOT NULL,
      is_user_only INTEGER NOT NULL,
      source_message_id TEXT,
      metadata TEXT NOT NULL,
      receipt_key TEXT NOT NULL UNIQUE,
      wakes INTEGER,
      wake_limit_reached INTEGER
    ) STRICT`.execute(db);

    await sql`CREATE INDEX conversation_thread_messages
      ON conversation_messages (thread_id, seq)`.execute(db);

    await sql`CREATE INDEX conversation_source_messages
      ON conversation_messages (source_message_id) WHERE source_message_id IS NOT NULL`.execute(db);

    await sql`CREATE INDEX conversation_recent_threads
      ON conversation_threads (changed_seq DESC)`.execute(db);

    await sql`CREATE TABLE conversation_shares (
      membership_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      PRIMARY KEY (membership_id, message_id)
    ) STRICT`.execute(db);
  },
};
