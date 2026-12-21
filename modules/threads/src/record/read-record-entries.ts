import type { ReadTx } from '@heynixie/kernel';
import { RECORD_CUT_AT, RECORD_PAGE_BYTES } from '../constants.ts';
import type { MessageRow } from '../messages/to-message.ts';
import type { ThreadsScope } from '../types.ts';
import { parseTextValue } from './parse-text-value.ts';
import { pickPageEntries } from './pick-page-entries.ts';
import { toRecordEntry } from './to-record-entry.ts';
import type { RecordEntry } from './types.ts';

// The page around its entries, with the longest cursor a page carries.
const PAGE_SHELL_BYTES = JSON.stringify({
  entries: [],
  next: `${'9'.repeat(15)}_${'9'.repeat(15)}`,
}).length;

// The entries of the first rows that fit one page, in their order, each cut short of a long text.
export async function readRecordEntries(
  tx: ReadTx<ThreadsScope>,
  rows: readonly MessageRow[],
): Promise<readonly RecordEntry[]> {
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  const entries = rows.map((row) => {
    const value = parseTextValue(payloads.get(row.event_id));

    return toRecordEntry(row, {
      value,
      start: 0,
      end: Math.min(value?.text.length ?? 0, RECORD_CUT_AT),
    });
  });

  return pickPageEntries(entries, RECORD_PAGE_BYTES - PAGE_SHELL_BYTES);
}
