import { EVENTS_OWNER } from '@heynixie/events';
import invariant from 'tiny-invariant';
import type { PayloadRead, ReadTransaction } from '../core-tier/types.ts';
import type { KernelContext } from '../kernel-parts.ts';

export interface OpenedEvent {
  readonly kind: string;

  // The payload as JSON, then each attachment and each derived part, as the log's keys open them.
  readonly texts: readonly string[];
}

const PAGE_SIZE = 500;

// Every event of the log that still holds words, opened, in log order. Throws on a part that
// doesn't open, because nobody can say what it holds.
export function readOpenedLog(context: KernelContext): Promise<readonly OpenedEvent[]> {
  return context.read(async (ktx) => {
    const opened: OpenedEvent[] = [];
    let afterSeq = 0;

    for (;;) {
      const page = await context.log.read(ktx.tx, { afterSeq, limit: PAGE_SIZE });

      for (const envelope of page) {
        const texts = await readTexts(context, ktx.tx, envelope.eventID);

        opened.push({ kind: envelope.kind, texts });

        afterSeq = envelope.seq;
      }

      if (page.length < PAGE_SIZE) {
        return opened.filter((event) => event.texts.length > 0);
      }
    }
  });
}

async function readTexts(
  context: KernelContext,
  tx: ReadTransaction,
  eventID: string,
): Promise<readonly string[]> {
  const log = context.log;
  const db = EVENTS_OWNER.toTables(tx);

  const payload = await log.readPayload(tx, eventID);

  const texts = [...toPayloadTexts(payload, eventID)];

  const attachments = await db
    .selectFrom('events_attachments')
    .select('attachment_id')
    .where('event_id', '=', eventID)
    .orderBy('position')
    .execute();

  for (const row of attachments) {
    const attachment = await log.readAttachment(tx, row.attachment_id);

    invariant(attachment.kind === 'present', `an attachment of event ${eventID} does not open`);

    texts.push(toText(attachment.bytes));
  }

  const derived = await db
    .selectFrom('events_derived')
    .select('name')
    .where('event_id', '=', eventID)
    .orderBy('name')
    .execute();

  for (const row of derived) {
    const part = await log.derived.read(tx, eventID, row.name);

    invariant(part.kind === 'present', `${row.name} of event ${eventID} does not open`);

    texts.push(toText(part.bytes));
  }

  return texts;
}

function toPayloadTexts(payload: PayloadRead, eventID: string): readonly string[] {
  invariant(payload.kind !== 'damaged', `the payload of event ${eventID} does not open`);

  return payload.kind === 'present' ? [JSON.stringify(payload.payload)] : [];
}

function toText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}
