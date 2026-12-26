import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// Each address, subject and word stays sealed in its event, so the tables name nobody.
export const MAIL_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-mail',
    up: async (db) => {
      await sql`CREATE TABLE mail_mailboxes (
        mailbox_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        secret_ref TEXT NOT NULL,
        connected_by TEXT NOT NULL,
        since_seq INTEGER NOT NULL,
        starts_at_ms INTEGER NOT NULL,
        connected_at_ms INTEGER NOT NULL,
        is_connected INTEGER NOT NULL,
        cursor TEXT,
        found_origins TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE mail_mails (
        mail_id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        mailbox_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        at_ms INTEGER NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('received', 'queued', 'sent', 'failed', 'unsure')),
        host_id TEXT,
        message_digest TEXT,
        is_unread INTEGER NOT NULL,
        event_id TEXT) STRICT`.execute(db);

      await sql`CREATE INDEX mail_mails_host ON mail_mails (host_id)`.execute(db);
      await sql`CREATE INDEX mail_mails_message ON mail_mails (message_digest)`.execute(db);
      await sql`CREATE INDEX mail_mails_thread ON mail_mails (thread_id, seq)`.execute(db);
      await sql`CREATE INDEX mail_mails_time ON mail_mails (at_ms, seq)`.execute(db);
    },
  },
];
