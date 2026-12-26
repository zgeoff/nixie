import type { ReadTx } from '@heynixie/kernel';
import { parseLinkedURLs } from '../state/parse-linked-urls.ts';
import type { WebScope } from '../types.ts';

export interface ReadLink {
  readonly url: string;
  readonly transcriptID: string;
}

// The URL behind a link's number, or null when no transcript shows it any more. It can hold a user name
// and a password, which nobody may see.
export async function readLink(tx: ReadTx<WebScope>, number: number): Promise<ReadLink | null> {
  const row = await tx.db
    .selectFrom('web_links')
    .select(['event_id', 'place', 'transcript_id'])
    .where('number', '=', number)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const opened = await tx.readPayload(row.event_id);

  const url = opened.kind === 'present' ? parseLinkedURLs(opened.payload)[row.place] : undefined;

  return url === undefined ? null : { url, transcriptID: row.transcript_id };
}
