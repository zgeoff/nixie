import type { ReadTx } from '@heynixie/kernel';
import { readToolLines } from '../state/read-tool-lines.ts';
import { readLineWords } from '../step/read-line-words.ts';
import type { CallParts, CallRow, CallsScope } from '../types.ts';

const PAGE = 100;

// Whether the call has anything to sum up: somebody spoke, or a tool gave something back. A brief that
// nobody spoke of is nothing.
export async function readHasSummary(
  tx: Pick<ReadTx<CallsScope>, 'db' | 'readPayloads' | 'wired'>,
  parts: Pick<CallParts, 'options' | 'threads'>,
  call: Pick<CallRow, 'call_id' | 'thread_id' | 'live_at_ms'>,
): Promise<boolean> {
  if (call.live_at_ms === null) {
    return false;
  }

  const used = await readToolLines(tx, call.call_id);

  if (used.length > 0) {
    return true;
  }

  let after: string | null = null;

  for (;;) {
    const page: Awaited<ReturnType<typeof parts.threads.readRecord>> =
      await parts.threads.readRecord(tx.wired, call.thread_id, {
        ...(after === null ? {} : { after }),
        limit: PAGE,
      });

    for (const message of page) {
      const line = await readLineWords(parts, tx.wired, message, call.thread_id);

      if (line !== null && line.who !== 'news') {
        return true;
      }
    }

    const newest = page.at(-1);

    if (newest === undefined || page.length < PAGE) {
      return false;
    }

    after = newest.id;
  }
}
