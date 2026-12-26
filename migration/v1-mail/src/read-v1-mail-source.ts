import type { V1Source } from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { listV1Tables } from './list-v1-tables.ts';
import type { V1Mail, V1MailSource } from './types.ts';

// Each row of a mail with v1's record of it, whose sealed part holds the words. A forget in v1 removes
// the key and leaves the record as it was, so a row without one is damage.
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
  key_id: z.string().min(1),
  sealed: z.instanceof(Uint8Array),
});

interface OpenedRow {
  readonly row: z.output<typeof mailRow>;
  readonly bytes: Uint8Array;
}

// Reads the mail that v1 kept, with its words opened. A v1 from before the mailbox has no table of it,
// and reads as empty.
export async function readV1MailSource(source: V1Source): Promise<V1MailSource> {
  if (!listV1Tables(source).has('mail_messages')) {
    return { mails: [], forgottenCount: 0, lostCount: 0 };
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
    // v1 seals a record's fields under the record's own key, bound to the key's ID.
    const opened = await source.openSealed(row.key_id, row.sealed, row.key_id);

    match(opened)
      .with({ kind: 'open' }, (open) => {
        kept.push({ row, bytes: open.bytes });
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

  const copies = readCopies(source);

  return {
    mails: kept.map((opened) =>
      toMail(opened, {
        threadID: threads.get(opened.row.thread_short_id) ?? opened.row.message_id,
        copies: copies.get(opened.row.short_id) ?? [],
      }),
    ),
    forgottenCount: gone.forgotten,
    lostCount: gone.lost,
  };
}

const copyRow = z.object({ sequence: z.int(), short_id: z.string() });

// The records of the arrival of each mail in v1's own mailbox, and of each wake that showed it, by the
// mail's short ID.
function readCopies(source: V1Source): ReadonlyMap<string, readonly number[]> {
  const rows = source
    .all(
      `SELECT sequence, json_extract(payload, '$.messageID') AS short_id FROM records
          WHERE kind = 'trigger.mail_arrived' AND json_extract(payload, '$.mailbox') = 'mail'
        UNION
        SELECT records.sequence, json_extract(shown.value, '$.messageID') AS short_id
          FROM records, json_each(records.payload, '$.mails') AS shown
          WHERE records.kind = 'trigger.mail_woke' AND json_extract(shown.value, '$.mailbox') = 'mail'
        ORDER BY sequence`,
    )
    .map((row) => copyRow.parse(row));

  const byMail = Map.groupBy(rows, (row) => row.short_id);

  return new Map(
    [...byMail].map(([shortID, found]) => [shortID, found.map((row) => row.sequence)]),
  );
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

function toMail(opened: OpenedRow, found: Pick<V1Mail, 'threadID' | 'copies'>): V1Mail {
  const row = opened.row;
  const fields: unknown = JSON.parse(new TextDecoder().decode(opened.bytes));
  const { messageIDHeader, ...words } = mailFields.parse(fields);

  return {
    ...words,
    mailID: row.message_id,
    shortID: row.short_id,
    direction: row.direction,
    threadID: found.threadID,
    threadShortID: row.thread_short_id,
    startsThread: found.threadID === row.message_id,
    hostID: row.host_message_id,
    atMs: row.received_at,
    isUnread: row.unread === 1,
    messageID: messageIDHeader === '' ? null : messageIDHeader,
    keptAtMs: row.recorded_at,
    sequence: row.record_sequence,
    keyID: row.key_id,
    copies: [row.record_sequence, ...found.copies],
  };
}
