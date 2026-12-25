import type { V1Source } from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { V1Text, V1TextSource } from './types.ts';

const tableRow = z.object({ name: z.string() });
const countRow = z.object({ count: z.int() });

// Each row of a text with v1's record of it, whose sealed part holds the sender and the words.
const textRow = z.object({
  text_id: z.string().min(1),
  short_id: z.string().min(1),
  message_id: z.string().min(1),
  received_at: z.int(),
  record_sequence: z.int(),
  recorded_at: z.int(),

  // null once a forget removed the key
  key_id: z.string().nullable(),
  sealed: z.instanceof(Uint8Array).nullable(),
});

const EMPTY: V1TextSource = { texts: [], forgottenCount: 0, lostCount: 0, claimCount: 0 };

// Reads the texts that v1 kept, with their words opened. A v1 from before the phone has none of its
// tables, and reads as empty.
export async function readV1TextSource(source: V1Source): Promise<V1TextSource> {
  const tables = source
    .all("SELECT name FROM sqlite_master WHERE type = 'table'")
    .map((row) => tableRow.parse(row).name);

  if (!tables.includes('phone_texts')) {
    return EMPTY;
  }

  const rows = source
    .all(
      `SELECT text_id, short_id, message_id, received_at, record_sequence, recorded_at, key_id, sealed
        FROM phone_texts LEFT JOIN records ON records.sequence = phone_texts.record_sequence
        ORDER BY record_sequence`,
    )
    .map((row) => textRow.parse(row));

  const texts: V1Text[] = [];
  const gone = { forgotten: 0, lost: 0 };

  for (const row of rows) {
    // v1 seals a record's fields under the record's own key, bound to the key's ID.
    const opened =
      row.key_id === null || row.sealed === null
        ? ({ kind: 'missing' } as const)
        : await source.openSealed(row.key_id, row.sealed, row.key_id);

    match(opened)
      .with({ kind: 'open' }, (open) => {
        texts.push(readText(source, row, open.bytes));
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

  const claims = countRow.parse(source.get('SELECT count(*) AS count FROM phone_send_claims'));

  return {
    texts,
    forgottenCount: gone.forgotten,
    lostCount: gone.lost,
    claimCount: claims.count,
  };
}

const textFields = z.object({ from: z.string(), body: z.string() });

type TextRow = z.output<typeof textRow>;

function readText(source: V1Source, row: TextRow, bytes: Uint8Array): V1Text {
  const fields: unknown = JSON.parse(new TextDecoder().decode(bytes));
  const words = textFields.parse(fields);

  return {
    textID: row.text_id,
    shortID: row.short_id,
    providerID: row.message_id,
    receivedAtMs: row.received_at,
    from: words.from,
    body: words.body,
    keptAtMs: row.recorded_at,
    sequences: [row.record_sequence, ...readCopies(source, row.short_id)],
  };
}

const copyRow = z.object({ sequence: z.int() });

// The arrival of the text in v1's mailbox of texts, and each wake that showed it.
function readCopies(source: V1Source, shortID: string): readonly number[] {
  return source
    .all(
      `SELECT sequence FROM records
        WHERE (kind = 'trigger.mail_arrived'
            AND json_extract(payload, '$.mailbox') = 'source:phone'
            AND json_extract(payload, '$.messageID') = ?1)
          OR (kind = 'trigger.mail_woke'
            AND EXISTS (SELECT 1 FROM json_each(records.payload, '$.mails')
              WHERE json_extract(json_each.value, '$.mailbox') = 'source:phone'
                AND json_extract(json_each.value, '$.messageID') = ?1))
        ORDER BY sequence`,
      shortID,
    )
    .map((row) => copyRow.parse(row).sequence);
}
