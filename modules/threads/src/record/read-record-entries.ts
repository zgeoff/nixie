import type { ReadTx } from '@heynixie/kernel';
import { RECORD_CUT_AT, RECORD_PAGE_BYTES } from '../constants.ts';
import type { MessageRow } from '../messages/to-message.ts';
import type { ThreadsScope } from '../types.ts';
import { parseTextValue } from './parse-text-value.ts';
import { pickPageEntries } from './pick-page-entries.ts';
import { pickTextPage } from './pick-text-page.ts';
import { scrubTextValue } from './scrub-text-value.ts';
import { toRecordEntry } from './to-record-entry.ts';
import type { RecordEntry } from './types.ts';

// The page around its entries, with the longest cursor a page carries.
const PAGE_SHELL_BYTES = JSON.stringify({
  entries: [],
  next: `${'9'.repeat(15)}_${'9'.repeat(15)}`,
}).length;

const ENTRY_MAX_BYTES = RECORD_PAGE_BYTES - PAGE_SHELL_BYTES;

// The entries of the first rows that fit one page, in their order, each cut short of a long text,
// and shorter still when its pasted spans would pass the page alone.
export async function readRecordEntries(
  tx: ReadTx<ThreadsScope>,
  rows: readonly MessageRow[],

  // The thread that reads, or null when none does.
  readerID: string | null,
  scrubText: (text: string) => string,
): Promise<readonly RecordEntry[]> {
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  const entries = rows.map((row) => {
    const value = scrubTextValue(parseTextValue(row, payloads.get(row.event_id)), scrubText);

    const measureBytes = (end: number) =>
      end > RECORD_CUT_AT
        ? Number.POSITIVE_INFINITY
        : Buffer.byteLength(JSON.stringify(toRecordEntry(row, { readerID, value, start: 0, end })));

    const page = pickTextPage(value?.text ?? '', 0, measureBytes, ENTRY_MAX_BYTES);

    return toRecordEntry(row, {
      readerID,
      value,
      start: 0,
      end: page.kind === 'page' ? page.end : 0,
    });
  });

  return pickPageEntries(entries, ENTRY_MAX_BYTES);
}
