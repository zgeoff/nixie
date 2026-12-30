import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import type { HistoryQuery } from './read-history.ts';
import { readThreadSummary } from './read-thread-summary.ts';
import type { OrdinaryMessage, OrdinaryOptions } from './types.ts';

const PAGE_SIZE = 30;

interface ThreadListQuery {
  readonly cursor?: string | undefined;
  readonly query?: string | undefined;
}

export async function readThreadList(
  tx: ReadTx<ChatScope>,
  input: ThreadListQuery,
  options: Pick<OrdinaryOptions, 'scrubText' | 'readImportedWords'>,
  readHistory: (tx: ReadTx<ChatScope>, query: HistoryQuery) => Promise<OrdinaryMessage[]>,
) {
  let before = input.cursor === undefined ? Number.MAX_SAFE_INTEGER : Number(input.cursor);
  const query = input.query?.trim().toLowerCase() ?? '';

  const items: (Awaited<ReturnType<typeof readThreadSummary>> & {
    messageID: string | null;
  })[] = [];

  for (;;) {
    const batch = await tx.db
      .selectFrom('conversation_threads')
      .selectAll()
      .where('changed_seq', '<', before)
      .orderBy('changed_seq', 'desc')
      .limit(PAGE_SIZE + 1)
      .execute();

    for (const row of batch) {
      const summary = await readThreadSummary(tx, row, options);

      if (summary.subject.toLowerCase().includes(query)) {
        if (items.length === PAGE_SIZE) {
          return { items, next: String(before) };
        }

        const latest = await readHistory(tx, {
          threadID: row.thread_id,
          isNewest: true,
          limit: 1,
        });

        items.push({ ...summary, messageID: latest[0]?.messageID ?? null });
      }

      before = row.changed_seq;
    }

    if (batch.length <= PAGE_SIZE) {
      return { items, next: null };
    }
  }
}
