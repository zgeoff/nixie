import type { ReadTx } from '@heynixie/kernel';
import type { Selectable } from 'kysely';
import { buildPageKey } from '../address/build-page-key.ts';
import { parseFetchedPayload } from '../state/parse-fetched-payload.ts';
import type { WebScope, WebTables } from '../types.ts';
import { pageIDSchema } from './page-id-schema.ts';
import type { StoredPage } from './types.ts';

export type PageRead =
  | { readonly kind: 'page'; readonly page: StoredPage }

  // no such page, or one that was forgotten or damaged
  | { readonly kind: 'unknown' }

  // from another transcript
  | { readonly kind: 'elsewhere' }

  // its words went to make room for newer pages
  | { readonly kind: 'dropped' };

export async function readPage(
  tx: ReadTx<WebScope>,
  pageID: string,
  transcriptID: string | null,
): Promise<PageRead> {
  const row = await tx.db
    .selectFrom('web_pages')
    .selectAll()
    .where('page_id', '=', pageID)
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'unknown' };
  }

  if (row.transcript_id !== transcriptID) {
    return { kind: 'elsewhere' };
  }

  if (row.is_dropped === 1) {
    return { kind: 'dropped' };
  }

  const page = await readStored(tx, row);

  return page === null ? { kind: 'unknown' } : { kind: 'page', page };
}

interface RecentQuery {
  readonly transcriptID: string;
  readonly urls: readonly string[];

  // how long a page answers in place of a fetch
  readonly copyMs: number;
}

// The newest page of the transcript that one of the URLs led to and that came lately, or null. Only a
// page that its site gave as asked counts.
export async function readRecentPage(
  tx: ReadTx<WebScope>,
  query: RecentQuery,
): Promise<StoredPage | null> {
  const keys = query.urls.map((url) => tx.fingerprint(buildPageKey(url)));

  const row = await tx.db
    .selectFrom('web_pages')
    .selectAll()
    .where('transcript_id', '=', query.transcriptID)
    .where((builder) =>
      builder.or([builder('sent_key', 'in', keys), builder('final_key', 'in', keys)]),
    )
    .where('status', '>=', 200)
    .where('status', '<=', 299)
    .where('is_dropped', '=', 0)
    .where('stored_at_ms', '>', tx.nowMs - query.copyMs)
    .orderBy('seq', 'desc')
    .executeTakeFirst();

  return row === undefined ? null : readStored(tx, row);
}

async function readStored(
  tx: ReadTx<WebScope>,
  row: Selectable<WebTables['web_pages']>,
): Promise<StoredPage | null> {
  const opened = await tx.readPayload(row.event_id);

  if (opened.kind !== 'present') {
    return null;
  }

  return {
    pageID: pageIDSchema.parse(row.page_id),
    ...parseFetchedPayload(opened.payload),
    status: row.status,
    contentType: row.content_type,
    isTruncated: row.is_truncated === 1,
  };
}
