import type { EventEnvelope, EventLog } from '@heynixie/events';
import type { ReadTransaction, Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { formatEventShape } from './format-event-shape.ts';
import { pickEventFeature } from './pick-event-feature.ts';

interface LogSource {
  readonly store: Store;
  readonly log: EventLog;
}

const PAGE = 200;

// The sorted lines of shapes.txt for every event the store holds. An erased event has no payload
// left, so it gives no line. dataKeys holds each feature's paths, under the feature's name.
export async function readEventShapes(
  source: LogSource,
  dataKeys: ReadonlyMap<string, readonly string[]>,
): Promise<readonly string[]> {
  const lines = new Set<string>();

  await source.store.withReadTransaction(async (tx) => {
    let page = await source.log.read(tx, { limit: PAGE });

    while (page.length > 0) {
      for (const envelope of page.filter((event) => event.payload.kind === 'present')) {
        const event = await readStoredEvent(source.log, tx, envelope);

        const feature = pickEventFeature(event);

        lines.add(formatEventShape(event, dataKeys.get(feature) ?? []));
      }

      page = await source.log.read(tx, { limit: PAGE, afterSeq: page.at(-1)?.seq ?? 0 });
    }
  });

  return [...lines].toSorted();
}

async function readStoredEvent(log: EventLog, tx: ReadTransaction, envelope: EventEnvelope) {
  const read = await log.readPayload(tx, envelope.eventID);

  invariant(read.kind === 'present', () => `${envelope.eventID} has a ${read.kind} payload`);

  const attachments: Uint8Array[] = [];

  for (const info of envelope.attachments) {
    const attachment = await log.readAttachment(tx, info.attachmentID);

    invariant(attachment.kind === 'present', () => `${info.attachmentID} is ${attachment.kind}`);

    attachments.push(attachment.bytes);
  }

  return {
    kind: envelope.kind,
    clear: envelope.clear,
    payload: read.payload,
    references: envelope.references,
    attachments,
  };
}
