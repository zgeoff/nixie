import type { ReadTx } from '@heynixie/kernel';
import { toLoginFreeText } from '../address/to-login-free-text.ts';
import { parseLinkNumber } from '../links/parse-link-number.ts';
import { readLink } from '../links/read-link.ts';
import { parseFetchedPayload } from '../state/parse-fetched-payload.ts';
import type { WebScope } from '../types.ts';
import type { FetchInput } from './fetch-input.ts';

// The address that a call names, also behind a link or a page ID. Nothing here opens a page.
export async function readShownAddress(tx: ReadTx<WebScope>, input: FetchInput): Promise<string> {
  if (input.url !== undefined) {
    return toLoginFreeText(input.url);
  }

  if (input.linkID !== undefined) {
    const number = parseLinkNumber(input.linkID);
    const link = number === null ? null : await readLink(tx, number);

    return link === null ? input.linkID : toLoginFreeText(link.url);
  }

  const page = await tx.db
    .selectFrom('web_pages')
    .select('event_id')
    .where('page_id', '=', input.pageID ?? '')
    .where('is_dropped', '=', 0)
    .executeTakeFirst();

  const opened = page === undefined ? null : await tx.readPayload(page.event_id);

  return opened?.kind === 'present'
    ? parseFetchedPayload(opened.payload).url
    : 'a page that nixie no longer has';
}
