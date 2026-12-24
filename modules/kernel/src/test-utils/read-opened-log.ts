import { EVENTS_OWNER } from '@heynixie/events';
import invariant from 'tiny-invariant';
import type { EventEnvelope, PayloadRead, ReadTransaction } from '../core-tier/types.ts';
import type { KernelContext } from '../kernel-parts.ts';

export interface OpenedEvent {
  // Never sealed, so its subject, references and clear fields can hold words of their own.
  readonly envelope: EventEnvelope;

  // The payload as JSON, then each attachment and each derived part, as the log's keys open them.
  readonly texts: readonly string[];
}

const PAGE_SIZE = 500;

// Every event of the log, opened, in log order. A forgotten one has no texts. Throws on a part that
// doesn't open, because nobody can say what it holds.
export function readOpenedLog(context: KernelContext): Promise<readonly OpenedEvent[]> {
  return context.read(async (ktx) => {
    const opened: OpenedEvent[] = [];
    let afterSeq = 0;

    for (;;) {
      const page = await context.log.read(ktx.tx, { afterSeq, limit: PAGE_SIZE });

      for (const envelope of page) {
        const texts = await readTexts(context, ktx.tx, envelope);

        opened.push({ envelope, texts });

        afterSeq = envelope.seq;
      }

      if (page.length < PAGE_SIZE) {
        return opened;
      }
    }
  });
}

async function readTexts(
  context: KernelContext,
  tx: ReadTransaction,
  envelope: EventEnvelope,
): Promise<readonly string[]> {
  const log = context.log;
  const eventID = envelope.eventID;

  const payload = await log.readPayload(tx, eventID);

  const texts = [...toPayloadTexts(payload, eventID)];

  for (const info of envelope.attachments) {
    const attachment = await log.readAttachment(tx, info.attachmentID);

    invariant(attachment.kind === 'present', `an attachment of event ${eventID} does not open`);

    texts.push(toText(attachment.bytes));
  }

  const derived = await EVENTS_OWNER.toTables(tx)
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
