export interface V1MailSeed {
  readonly mailID: string;
  readonly shortID: string;
  readonly threadShortID: string;
  readonly direction: 'in' | 'out';
  readonly receivedAtMs: number;
  readonly isUnread: boolean;
  readonly sequence: number;
}

// The statements that build v1's table of its mail, as its migration does, and fill it.
export function buildV1MailSQL(mails: readonly V1MailSeed[]): readonly string[] {
  return [
    `CREATE TABLE mail_messages (message_id TEXT PRIMARY KEY, short_id TEXT NOT NULL UNIQUE,
      thread_short_id TEXT NOT NULL, host_message_id TEXT NOT NULL UNIQUE, direction TEXT NOT NULL,
      received_at INTEGER NOT NULL, unread INTEGER NOT NULL, header_hash TEXT NOT NULL,
      record_sequence INTEGER NOT NULL, updated_sequence INTEGER NOT NULL) STRICT`,
    ...mails.map(
      (mail) =>
        `INSERT INTO mail_messages VALUES ('${mail.mailID}', '${mail.shortID}', '${mail.threadShortID}',
          'host-${mail.shortID}', '${mail.direction}', ${String(mail.receivedAtMs)},
          ${mail.isUnread ? '1' : '0'}, 'hash-${mail.shortID}', ${String(mail.sequence)},
          ${String(mail.sequence)})`,
    ),
  ];
}
