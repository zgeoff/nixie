import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { GoogleScope } from '../../types.ts';
import { MAIL_KINDS } from '../constants.ts';

export interface PollStart {
  // Where the last poll of the mailbox ended, or null before the first.
  readonly last: { readonly place: string; readonly atMs: number } | null;

  // Google's IDs of the threads that nixie sent mail into since the last poll.
  readonly sentThreads: readonly string[];

  // The seq of the latest of those mails, or 0 for none.
  readonly sentSeq: number;
}

const sentPayload = z.object({ threadGoogleID: z.string().min(1) });

// Where the next poll of an account begins.
export async function readPollStart(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'readPayload'>,
  accountID: string,
): Promise<PollStart> {
  const last = await tx.db
    .selectFrom('google_places')
    .selectAll()
    .where('account_id', '=', accountID)
    .executeTakeFirst();

  const rows = await tx.db
    .selectFrom('google_sent')
    .select(['event_id', 'seq'])
    .where('account_id', '=', accountID)
    .where('thread_digest', 'is not', null)
    .where('is_read', '=', 0)
    .orderBy('seq')
    .execute();

  const sentThreads = new Set<string>();

  for (const row of rows) {
    // A retained digest can match replies even when no thread ID remains for a rescan.
    const opened = row.event_id === null ? null : await tx.readPayload(row.event_id);

    if (opened?.kind === 'present') {
      sentThreads.add(parseStored(MAIL_KINDS.sent, sentPayload, opened.payload).threadGoogleID);
    }
  }

  return {
    last: last === undefined ? null : { place: last.place, atMs: last.polled_at_ms },
    sentThreads: [...sentThreads],
    sentSeq: rows.at(-1)?.seq ?? 0,
  };
}
