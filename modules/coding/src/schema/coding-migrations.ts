import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';

// The tables hold IDs, times and states alone. A name, a brief and what a session says stay sealed in
// the events that the rows name.
export const CODING_MIGRATIONS: readonly Migration[] = [
  { name: 'create-coding', up: createCodingTables },
  { name: 'create-coding-messages', up: createCodingMessages },
];

async function createCodingTables(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE TABLE coding_service (
    service_id TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    origin TEXT NOT NULL,
    within_range TEXT,
    targets TEXT NOT NULL,
    agent TEXT,
    principal TEXT NOT NULL,
    key_ref TEXT NOT NULL,
    connected_by TEXT NOT NULL,
    cursor TEXT,
    key_refused TEXT) STRICT`.execute(db);

  await sql`CREATE TABLE coding_sessions (
    session_id TEXT PRIMARY KEY,
    external_id TEXT,
    how TEXT NOT NULL CHECK (how IN ('found', 'started', 'joined')),
    state TEXT NOT NULL CHECK (state IN
      ('starting', 'running', 'waiting', 'idle', 'ended', 'gone', 'failed', 'lost')),
    is_followed INTEGER NOT NULL CHECK (is_followed IN (0, 1)),
    is_closed INTEGER NOT NULL CHECK (is_closed IN (0, 1)),
    is_stop_wanted INTEGER NOT NULL CHECK (is_stop_wanted IN (0, 1)),
    thread_id TEXT,
    watched TEXT NOT NULL,
    words_event_id TEXT NOT NULL,
    start_event_id TEXT,
    action_id TEXT,
    target TEXT,
    cursor TEXT,
    question_event_id TEXT,
    last_event_at_ms INTEGER,
    since_ms INTEGER NOT NULL) STRICT`.execute(db);

  await sql`CREATE UNIQUE INDEX coding_sessions_followed ON coding_sessions (external_id)
    WHERE is_followed = 1`.execute(db);

  await sql`CREATE INDEX coding_sessions_external ON coding_sessions (external_id)`.execute(db);

  await sql`CREATE TABLE coding_history (
    event_id TEXT PRIMARY KEY,
    seq INTEGER NOT NULL,
    session_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN
      ('running', 'waiting', 'idle', 'ended', 'gone', 'progress', 'blocked', 'decision',
       'answered', 'unanswered', 'lost')),
    at_ms INTEGER NOT NULL,
    event_key TEXT,
    message_ref TEXT,
    telling TEXT NOT NULL CHECK (telling IN ('due', 'told', 'quiet')),
    wakes INTEGER NOT NULL CHECK (wakes IN (0, 1)),
    UNIQUE (session_id, event_key)) STRICT`.execute(db);

  await sql`CREATE INDEX coding_history_session ON coding_history (session_id, seq)`.execute(db);

  await sql`CREATE INDEX coding_history_due ON coding_history (seq)
    WHERE telling = 'due'`.execute(db);

  await sql`CREATE TABLE coding_questions (
    action_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    thread_id TEXT,
    asked_seq INTEGER NOT NULL,
    message_ref TEXT) STRICT`.execute(db);

  await sql`CREATE INDEX coding_questions_session ON coding_questions (session_id)`.execute(db);

  await sql`CREATE TABLE coding_rounds (
    session_id TEXT NOT NULL,
    thread_id TEXT NOT NULL,
    rounds INTEGER NOT NULL,
    message_id TEXT,
    has_written INTEGER NOT NULL CHECK (has_written IN (0, 1)),
    PRIMARY KEY (session_id, thread_id)) STRICT`.execute(db);
}

async function createCodingMessages(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE TABLE coding_messages (
    action_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    at_ms INTEGER NOT NULL,
    words_event_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('waiting', 'sent', 'failed', 'unsure'))) STRICT`.execute(
    db,
  );

  await sql`CREATE INDEX coding_messages_session ON coding_messages (session_id, seq)`.execute(db);
}
