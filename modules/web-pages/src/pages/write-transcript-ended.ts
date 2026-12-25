import type { WriteTx } from '@heynixie/kernel';
import { LINKS_SUBJECT_TYPE, PAGE_SUBJECT_TYPE } from '../constants.ts';
import type { WebScope } from '../types.ts';

// Drops the pages and the links of a transcript that nothing reads any more. What the assistant read
// of them stays in the conversation.
export async function writeTranscriptEnded(
  tx: WriteTx<WebScope>,
  transcriptID: string,
): Promise<void> {
  const pages = await tx.db
    .selectFrom('web_pages')
    .select('page_id')
    .where('transcript_id', '=', transcriptID)
    .where('is_dropped', '=', 0)
    .execute();

  for (const page of pages) {
    await tx.dropWords({ type: PAGE_SUBJECT_TYPE, id: page.page_id });
  }

  const links = await tx.db
    .selectFrom('web_links')
    .select('links_id')
    .distinct()
    .where('transcript_id', '=', transcriptID)
    .execute();

  for (const row of links) {
    await tx.dropWords({ type: LINKS_SUBJECT_TYPE, id: row.links_id });
  }
}
