import type { V1Source } from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { V1Mail, V1MailSource } from './types.ts';

const tableRow = z.object({ name: z.string() });

// Each row of a mail with v1's record of it, whose sealed part holds the words.
const mailRow = z.object({
  message_id: z.string().min(1),
  short_id: z.string().min(1),
  thread_short_id: z.string().min(1),
  host_message_id: z.string().min(1),
  direction: z.enum(['in', 'out']),
  received_at: z.int(),
  unread: z.int(),
  record_sequence: z.int(),
  recorded_at: z.int(),

  // null once a forget removed the key
  key_id: z.string().nullable(),
  sealed: z.instanceof(Uint8Array).nullable(),
});

type MailRow = z.output<typeof mailRow>;

interface OpenedRow {
  readonly row: MailRow;
  readonly keyID: string;
  readonly bytes: Uint8Array;
}

const EMPTY: V1MailSource = { mails: [], forgottenCount: 0, lostCount: 0 };

// Reads the mail that v1 kept, with its words opened. A v1 from before the mailbox has no table of it,
// and reads as empty.
export async function readV1MailSource(source: V1Source): Promise<V1MailSource> {
  const tables = source
    .all("SELECT name FROM sqlite_master WHERE type = 'table'")
    .map((row) => tableRow.parse(row).name);

  if (!tables.includes('mail_messages')) {
    return EMPTY;
  }

  const rows = source
    .all(
      `SELECT message_id, short_id, thread_short_id, host_message_id, direction, received_at, unread,
          record_sequence, recorded_at, key_id, sealed
        FROM mail_messages LEFT JOIN records ON records.sequence = mail_messages.record_sequence
        ORDER BY record_sequence`,
    )
    .map((row) => mailRow.parse(row));

  const kept: OpenedRow[] = [];
  const gone = { forgotten: 0, lost: 0 };

  for (const row of rows) {
    const keyID = row.key_id;

    if (keyID === null || row.sealed === null) {
      gone.forgotten += 1;
      continue;
    }

    // v1 seals a record's fields under the record's own key, bound to the key's ID.
    const opened = await source.openSealed(keyID, row.sealed, keyID);

    match(opened)
      .with({ kind: 'open' }, (open) => {
        kept.push({ row, keyID, bytes: open.bytes });
      })
      .with({ kind: 'missing' }, () => {
        gone.forgotten += 1;
      })
      .with({ kind: 'discarded' }, { kind: 'lost' }, { kind: 'absent' }, () => {
        gone.lost += 1;
      })
      .with({ kind: 'unreadable' }, () => {
        invariant(false, 'the import refuses a source whose record does not open, before this');
      })
      .exhaustive();
  }

  const threads = new Map<string, string>();

  for (const opened of kept) {
    const threadShortID = opened.row.thread_short_id;

    if (!threads.has(threadShortID)) {
      threads.set(threadShortID, opened.row.message_id);
    }
  }

  return {
    mails: kept.map((opened) =>
      readMail(source, opened, threads.get(opened.row.thread_short_id) ?? opened.row.message_id),
    ),
    forgottenCount: gone.forgotten,
    lostCount: gone.lost,
  };
}

const attachment = z.object({
  name: z.string(),
  bytes: z.int(),

  // absent for a mail that v1 sent, which kept no bytes
  isStored: z.boolean().default(false),
});

const mailFields = z.object({
  // Absent for a sent mail that v1 found again at the service.
  from: z.string().default(''),
  to: z.array(z.string()),
  cc: z.array(z.string()).default([]),
  subject: z.string(),
  text: z.string(),
  html: z.string().default(''),
  attachments: z.array(attachment),
  messageIDHeader: z.string(),
  references: z.array(z.string()),
});

function readMail(source: V1Source, opened: OpenedRow, threadID: string): V1Mail {
  const row = opened.row;
  const fields: unknown = JSON.parse(new TextDecoder().decode(opened.bytes));
  const words = mailFields.parse(fields);

  return {
    mailID: row.message_id,
    shortID: row.short_id,
    direction: row.direction,
    threadID,
    threadShortID: row.thread_short_id,
    startsThread: threadID === row.message_id,
    hostID: row.host_message_id,
    atMs: row.received_at,
    isUnread: row.unread === 1,
    from: words.from,
    to: words.to,
    cc: words.cc,
    subject: words.subject,
    text: words.text,
    html: words.html,
    attachments: words.attachments,
    messageID: words.messageIDHeader === '' ? null : words.messageIDHeader,
    references: words.references,
    keptAtMs: row.recorded_at,
    sequence: row.record_sequence,
    keyID: opened.keyID,
    copies: [row.record_sequence, ...readCopies(source, row.short_id)],
  };
}

const copyRow = z.object({ sequence: z.int() });

// The arrival of the mail in v1's own mailbox, and each wake that showed it.
function readCopies(source: V1Source, shortID: string): readonly number[] {
  return source
    .all(
      `SELECT sequence FROM records
        WHERE (kind = 'trigger.mail_arrived'
            AND json_extract(payload, '$.mailbox') = 'mail'
            AND json_extract(payload, '$.messageID') = ?1)
          OR (kind = 'trigger.mail_woke'
            AND EXISTS (SELECT 1 FROM json_each(records.payload, '$.mails')
              WHERE json_extract(json_each.value, '$.mailbox') = 'mail'
                AND json_extract(json_each.value, '$.messageID') = ?1))
        ORDER BY sequence`,
      shortID,
    )
    .map((row) => copyRow.parse(row).sequence);
}
