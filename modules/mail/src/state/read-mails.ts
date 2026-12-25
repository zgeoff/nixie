import type { ReadTx } from '@heynixie/kernel';
import type { MailRow, MailScope } from '../types.ts';
import { parseMailEvent } from './parse-mail-event.ts';
import type { ReceivedPayload } from './parse-mail-event.ts';

export interface OpenedMail {
  readonly row: MailRow;

  // null when its record is damaged.
  readonly words: ReceivedPayload | null;
}

// The words of mails, in one batch. One that is forgotten is left out, and a damaged one hides only its
// own words.
export async function readMails(
  tx: Pick<ReadTx<MailScope>, 'readPayloads'>,
  rows: readonly MailRow[],
): Promise<readonly OpenedMail[]> {
  const kept = rows.flatMap((row) =>
    row.event_id === null ? [] : [{ row, eventID: row.event_id }],
  );

  if (kept.length === 0) {
    return [];
  }

  const opened = await tx.readPayloads(kept.map((mail) => mail.eventID));

  return kept.map((mail) => {
    const payload = opened.get(mail.eventID);

    return {
      row: mail.row,
      words: payload?.kind === 'present' ? toWords(mail.row, payload.payload) : null,
    };
  });
}

function toWords(
  row: MailRow,
  payload: Parameters<typeof parseMailEvent.receivedPayload>[0],
): ReceivedPayload {
  if (row.state === 'received') {
    return parseMailEvent.receivedPayload(payload);
  }

  const queued = parseMailEvent.queuedPayload(payload);

  return {
    ...queued,
    toTotal: queued.to.length,
    cc: [],
    ccTotal: 0,
    html: '',
    isCut: false,
    attachmentsTotal: queued.attachments.length,
  };
}

// One mail with its words, or null for one that is unknown, forgotten or damaged.
export async function readMail(
  tx: Pick<ReadTx<MailScope>, 'db' | 'readPayloads'>,
  mailID: string,
): Promise<{ readonly row: MailRow; readonly words: ReceivedPayload } | null> {
  const row = await readMailRow(tx, mailID);

  const [mail] = row === undefined ? [] : await readMails(tx, [row]);

  return mail === undefined || mail.words === null ? null : { row: mail.row, words: mail.words };
}

// The row of a mail, a forgotten one too, or undefined for an ID that names none.
export function readMailRow(
  tx: Pick<ReadTx<MailScope>, 'db'>,
  mailID: string,
): Promise<MailRow | undefined> {
  return tx.db
    .selectFrom('mail_mails')
    .selectAll()
    .where('mail_id', '=', mailID)
    .executeTakeFirst();
}
