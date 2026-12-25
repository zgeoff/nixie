import type { WriteTx } from '@heynixie/kernel';
import { parseLinkMarks } from '@heynixie/page-text';
import { buildPageKey } from '../address/build-page-key.ts';
import { PAGE_SUBJECT_TYPE, WEB_KINDS } from '../constants.ts';
import { writeTaggedText } from '../links/write-tagged-text.ts';
import type { WebScope, WebSettings } from '../types.ts';
import { collectPageParts } from './collect-page-parts.ts';
import type { ReadPage, StoredPage } from './types.ts';

// Keeps a page in the transcript, with its links numbered, and makes room for it.
export async function writePage(
  tx: WriteTx<WebScope>,
  settings: WebSettings,
  transcriptID: string,
  page: ReadPage,
): Promise<StoredPage> {
  const linked = await writeTaggedText(
    tx,
    { parts: parseLinkMarks(page.text), targets: page.links },
    { transcriptID, pageURL: page.url, limits: settings },
  );

  const parts = collectPageParts(linked, settings.partBytes);
  const subject = tx.newSubject(PAGE_SUBJECT_TYPE);

  await tx.append({
    kind: WEB_KINDS.fetched,
    subject,
    clear: {
      transcriptID,
      status: page.status,
      contentType: page.contentType,
      bytes: parts.reduce((sum, part) => sum + Buffer.byteLength(part), 0),
      isTruncated: page.isTruncated,
      sentKey: tx.fingerprint(buildPageKey(page.sentURL)),
      finalKey: tx.fingerprint(buildPageKey(page.finalURL)),
    },
    copies: [],
    payload: { url: page.url, parts, blocked: page.blocked },
  });

  await removeOldestPages(tx, transcriptID, settings.transcriptBytes);

  return {
    pageID: subject.id,
    url: page.url,
    status: page.status,
    contentType: page.contentType,
    isTruncated: page.isTruncated,
    blocked: page.blocked,
    parts,
  };
}

// Drops the words of the oldest pages past the transcript's limit, and never those of the newest.
async function removeOldestPages(
  tx: WriteTx<WebScope>,
  transcriptID: string,
  limitBytes: number,
): Promise<void> {
  const pages = await tx.db
    .selectFrom('web_pages')
    .select(['page_id', 'bytes'])
    .where('transcript_id', '=', transcriptID)
    .where('is_dropped', '=', 0)
    .orderBy('seq', 'desc')
    .execute();

  let kept = 0;

  for (const [index, page] of pages.entries()) {
    kept += page.bytes;

    if (index > 0 && kept > limitBytes) {
      await tx.dropWords({ type: PAGE_SUBJECT_TYPE, id: page.page_id });
    }
  }
}
