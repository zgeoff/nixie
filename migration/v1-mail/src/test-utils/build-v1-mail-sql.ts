import type { V1MailSeed } from './build-v1-mail.ts';

// The statements that build v1's table of its mail, as its migration does, and fill it.
export function buildV1MailSQL(rows: readonly V1MailSeed['row'][]): readonly string[] {
  return [
    `CREATE TABLE mail_messages (message_id TEXT PRIMARY KEY, short_id TEXT NOT NULL UNIQUE,
      thread_short_id TEXT NOT NULL, host_message_id TEXT NOT NULL UNIQUE, direction TEXT NOT NULL,
      received_at INTEGER NOT NULL, unread INTEGER NOT NULL, header_hash TEXT NOT NULL,
      record_sequence INTEGER NOT NULL, updated_sequence INTEGER NOT NULL) STRICT`,
    ...rows.map(
      (row) =>
        `INSERT INTO mail_messages VALUES ('${row.mailID}', '${row.shortID}', '${row.threadShortID}',
          'host-${row.shortID}', '${row.direction}', ${String(row.receivedAtMs)},
          ${row.isUnread ? '1' : '0'}, 'hash-${row.shortID}', ${String(row.sequence)},
          ${String(row.sequence)})`,
    ),
  ];
}
