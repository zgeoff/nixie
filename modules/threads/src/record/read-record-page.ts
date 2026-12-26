import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { buildRecordSelect } from './build-record-select.ts';
import type { RecordFilter } from './build-record-select.ts';
import { readRecordEntries } from './read-record-entries.ts';
import type { RecordPage } from './types.ts';

export interface PageRequest {
  readonly order: 'oldest' | 'newest';

  // The place of the last message of the page before.
  readonly afterSeq: number | null;
  readonly limit: number;

  // The thread that reads, or null when none does.
  readonly readerID: string | null;
}

// One page in time order, with no search. Its cursor is the place of its last message.
export async function readRecordPage(
  tx: ReadTx<ThreadsScope>,
  filter: RecordFilter,
  page: PageRequest,
  scrubText: (text: string) => string,
): Promise<RecordPage> {
  const isNewest = page.order === 'newest';
  const direction = isNewest ? 'desc' : 'asc';
  const past = isNewest ? '<' : '>';

  let select = buildRecordSelect(tx, filter)
    .selectAll()
    .orderBy('seq', direction)
    .limit(page.limit + 1);

  if (page.afterSeq !== null) {
    select = select.where('seq', past, page.afterSeq);
  }

  const rows = await select.execute();
  const entries = await readRecordEntries(tx, rows.slice(0, page.limit), page.readerID, scrubText);

  const last = rows[entries.length - 1];

  return {
    entries,
    next: rows.length > entries.length && last !== undefined ? String(last.seq) : null,
  };
}
