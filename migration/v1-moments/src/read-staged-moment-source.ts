import type { EventLog } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS } from '@heynixie/threads/import';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { MEMORY_TYPE } from './constants.ts';
import type { V1Content, V1MomentSource, V1ThreadRecord } from './types.ts';

// Fills in what only the staged store knows: the opened words of each record, where the conversation
// importer put each message, and which linked memories the memory importer brought.
export function readStagedMomentSource(
  source: V1MomentSource,
  target: StagedStore,
): Promise<V1MomentSource> {
  return target.read(async (tx, log) => {
    const changes: V1ThreadRecord[] = [];
    const stretches: V1ThreadRecord[] = [];

    for (const record of source.changes) {
      const content = await readContent(tx, log, target, record);

      changes.push({ ...record, content });
    }

    for (const record of source.stretches) {
      const eventID = target.eventIDOf(record.sequence);

      const messageSeq = await readMessageSeq(tx, log, eventID);

      // A message is read where it is, so its words stay unread here.
      const content =
        messageSeq === null ? await readContent(tx, log, target, record) : record.content;

      stretches.push({ ...record, content, messageSeq });
    }

    const links: V1MomentSource['links'][number][] = [];

    for (const link of source.links) {
      const events = await log.read(tx, {
        subject: { type: MEMORY_TYPE, id: link.itemID },
        limit: 1,
      });

      links.push({ ...link, isItemThere: events.length > 0 });
    }

    return { ...source, links, changes, stretches };
  });
}

async function readContent(
  tx: ReadTransaction,
  log: EventLog,
  target: StagedStore,
  record: V1ThreadRecord,
): Promise<V1Content> {
  if (record.content.kind !== 'unread') {
    return record.content;
  }

  const read = await log.readPayload(tx, target.eventIDOf(record.sequence));

  const fields = read.kind === 'present' ? read.payload['fields'] : undefined;

  return isRecord(fields) ? { kind: 'open', fields } : { kind: 'gone' };
}

// The conversation importer gave each message the ID of the history event that holds its record.
async function readMessageSeq(
  tx: ReadTransaction,
  log: EventLog,
  eventID: string,
): Promise<number | null> {
  const events = await log.read(tx, {
    subject: { type: MESSAGE_SUBJECT_TYPE, id: eventID },
    limit: 10,
  });

  const message = events.find(
    (event) => event.kind === THREAD_KINDS.said || event.kind === THREAD_KINDS.delivered,
  );

  return message?.seq ?? null;
}
