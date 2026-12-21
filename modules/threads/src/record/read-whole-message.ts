import type { ReadTx } from '@heynixie/kernel';
import { RECORD_PAGE_BYTES, TEXT_TYPE } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { parseTextValue } from './parse-text-value.ts';
import { pickTextPage } from './pick-text-page.ts';
import { toRecordEntry } from './to-record-entry.ts';
import type { RecordPage } from './types.ts';

// One page of one message of any thread, from a place in its text, or null when no thread holds
// words under the ID. A forgotten message reads as one page with no text.
export async function readWholeMessage(
  tx: ReadTx<ThreadsScope>,
  messageID: string,
  start: number,
): Promise<RecordPage | null> {
  const row = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('message_id', '=', messageID)
    .where('type', '=', TEXT_TYPE)
    .where('state', 'in', ['unread', 'taken', 'shown'])
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const payloads = await tx.readPayloads([row.event_id]);

  const value = parseTextValue(payloads.get(row.event_id));
  const length = value?.text.length ?? 0;

  // The page around the text, with every pasted span and the longest cursor, so the whole result
  // fits the bytes.
  const shell = {
    entries: [{ ...toRecordEntry(row, { value, start: 0, end: length }), text: '' }],
    next: `m${'9'.repeat(15)}`,
  };

  const page = pickTextPage(
    value?.text ?? '',
    Math.min(start, length),
    RECORD_PAGE_BYTES - Buffer.byteLength(JSON.stringify(shell)),
  );

  return {
    entries: [toRecordEntry(row, { value, start: page.start, end: page.end })],
    next: page.next === null ? null : `m${String(page.next)}`,
  };
}
