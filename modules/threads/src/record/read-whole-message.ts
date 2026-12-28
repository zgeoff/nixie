import type { ReadTx } from '@heynixie/kernel';
import { RECORD_PAGE_BYTES } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { parseTextValue } from './parse-text-value.ts';
import { pickTextPage } from './pick-text-page.ts';
import { scrubTextValue } from './scrub-text-value.ts';
import { toRecordEntry } from './to-record-entry.ts';
import type { RecordPage } from './types.ts';

// unknown-message: no thread the caller may read holds words under the ID. inside-character: start
// falls between the two halves of one character, which no page's next ever does. past-end: start is
// at or past the end of the text, which no page's next ever is.
export type WholeMessagePage =
  | { readonly kind: 'page'; readonly page: RecordPage }
  | { readonly kind: 'unknown-message' }
  | { readonly kind: 'inside-character' }
  | { readonly kind: 'past-end' };

// The longest cursor a page can carry, so the measured page is never smaller than the one returned.
const LONGEST_NEXT = `m${'9'.repeat(15)}`;

export interface WholeRead {
  readonly messageID: string;
  readonly start: number;

  // The thread that reads, or null when none does.
  readonly readerID: string | null;

  // The types that hold words.
  readonly types: readonly string[];

  // Whether the caller may read the thread that holds the message.
  readonly canRead: (threadID: string) => Promise<boolean>;
}

// One page of one message of any thread the caller may read, from a place in its text. The page
// counts the whole result, its pasted spans included. A forgotten message reads as one page with no
// text.
export async function readWholeMessage(
  tx: ReadTx<ThreadsScope>,
  read: WholeRead,
  scrubText: (text: string) => string,
): Promise<WholeMessagePage> {
  const row = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('message_id', '=', read.messageID)
    .where('type', 'in', read.types)
    .where('state', 'in', ['unread', 'taken', 'shown'])
    .executeTakeFirst();

  // Before the words are opened, so no answer about their length or state reaches the caller.
  if (row === undefined || !(await read.canRead(row.thread_id))) {
    return { kind: 'unknown-message' };
  }

  const payloads = await tx.readPayloads([row.event_id]);

  const value = scrubTextValue(parseTextValue(row, payloads.get(row.event_id)), scrubText);
  const text = value?.text ?? '';
  const start = read.start;
  const readerID = read.readerID;

  const measureBytes = (end: number) =>
    Buffer.byteLength(
      JSON.stringify({
        entries: [toRecordEntry(row, { readerID, value, start, end })],
        next: LONGEST_NEXT,
      }),
    );

  const page = pickTextPage(text, start, measureBytes, RECORD_PAGE_BYTES);

  if (page.kind !== 'page') {
    return page;
  }

  return {
    kind: 'page',
    page: {
      entries: [toRecordEntry(row, { readerID, value, start: page.start, end: page.end })],
      next: page.next === null ? null : `m${String(page.next)}`,
    },
  };
}
