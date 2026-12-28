import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const THREAD_MIGRATION: Migration = {
  name: 'create-threads',
  up: async (db) => {
    await sql`CREATE TABLE conversation_threads (
      thread_id TEXT PRIMARY KEY,
      creator_inbox_id TEXT,
      origin_message_id TEXT,
      changed_seq INTEGER NOT NULL) STRICT`.execute(db);

    await sql`CREATE TABLE conversation_memberships (
      membership_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      model TEXT,
      UNIQUE (thread_id, agent_id)) STRICT`.execute(db);

    await sql`CREATE TABLE conversation_inboxes (
      inbox_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      membership_id TEXT NOT NULL,
      assignment_id TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      state TEXT NOT NULL,
      continues_inbox_id TEXT,
      start_message_id TEXT,
      reply_message_id TEXT,
      return_inbox_id TEXT,
      return_wake INTEGER NOT NULL,
      report_thread_id TEXT,
      is_blind INTEGER NOT NULL,
      operations TEXT,
      has_final INTEGER NOT NULL,
      linked_seq INTEGER NOT NULL,
      opened_seq INTEGER NOT NULL) STRICT`.execute(db);

    await sql`CREATE INDEX conversation_inboxes_thread
      ON conversation_inboxes (thread_id, opened_seq)`.execute(db);

    await sql`CREATE TABLE conversation_publications (
      thread_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      inbox_id TEXT NOT NULL,
      sender_inbox_id TEXT,
      assignment_id TEXT,
      turn_id TEXT,
      audience TEXT NOT NULL,
      seq INTEGER NOT NULL,
      PRIMARY KEY (thread_id, message_id)) STRICT`.execute(db);

    await sql`CREATE INDEX conversation_publications_order
      ON conversation_publications (thread_id, seq)`.execute(db);

    await sql`CREATE INDEX conversation_publications_message
      ON conversation_publications (message_id)`.execute(db);

    await sql`CREATE TABLE conversation_readers (
      thread_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      membership_id TEXT NOT NULL,
      PRIMARY KEY (thread_id, message_id, membership_id)) STRICT`.execute(db);

    await sql`CREATE TABLE conversation_deliveries (
      message_id TEXT NOT NULL,
      inbox_id TEXT NOT NULL,
      copy_message_id TEXT NOT NULL,
      sender_key TEXT NOT NULL,
      turn_id TEXT,
      PRIMARY KEY (inbox_id, copy_message_id)) STRICT`.execute(db);

    await sql`CREATE INDEX conversation_deliveries_message
      ON conversation_deliveries (message_id)`.execute(db);

    await sql`CREATE TABLE conversation_waits (
      waiter_inbox_id TEXT NOT NULL,
      recipient_inbox_id TEXT NOT NULL,
      PRIMARY KEY (waiter_inbox_id, recipient_inbox_id)) STRICT`.execute(db);
  },
};
