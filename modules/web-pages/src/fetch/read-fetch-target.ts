import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { parsePageAddress } from '../address/parse-page-address.ts';
import type { PageAddress } from '../address/parse-page-address.ts';
import { rewritePageURL } from '../address/rewrite-page-url.ts';
import { parseLinkNumber } from '../links/parse-link-number.ts';
import { readLink } from '../links/read-link.ts';
import { readPage, readRecentPage } from '../pages/read-page.ts';
import type { StoredPage } from '../pages/types.ts';
import type { WebOptions, WebScope, WebSettings } from '../types.ts';
import type { FetchInput } from './fetch-input.ts';
import type { FetchRefusal } from './fetch-refusal.ts';
import type { PageView } from './types.ts';

export interface AddressTarget {
  readonly kind: 'address';

  // the text that the call gave, or the URL behind its link
  readonly asked: string;
  readonly given: PageAddress;

  // the raw or JSON form of a known site's page, which goes first
  readonly rewritten: PageAddress | null;
  readonly transcriptID: string;
  readonly view: PageView;

  // a page that answers in place of a fetch
  readonly recent: StoredPage | null;
}

export type FetchTarget =
  | AddressTarget
  | { readonly kind: 'page'; readonly page: StoredPage; readonly view: PageView }
  | { readonly kind: 'refused'; readonly refusal: FetchRefusal };

export interface TargetDeps extends Pick<WebOptions, 'readTranscript'> {
  readonly settings: WebSettings;
}

// What a call names, in the transcript that it comes from.
export async function readFetchTarget(
  deps: TargetDeps,
  tx: ReadTx<WebScope> & { readonly action: Pick<ActionOrigin, 'cause'> },
  input: FetchInput,
): Promise<FetchTarget> {
  const view: PageView =
    input.find === undefined
      ? { kind: 'part', part: input.part ?? 1 }
      : { kind: 'find', query: input.find };

  const transcript = await deps.readTranscript(tx.wired, tx.action);

  if (transcript === null) {
    return refuseTarget({
      kind: 'failed',
      reason:
        'nixie keeps a page only for a conversation or a task, and this call comes from neither',
    });
  }

  if (input.pageID !== undefined) {
    return readPageTarget(tx, input.pageID, transcript.id, view);
  }

  const asked = await readAsked(tx, input, transcript.id);

  if (typeof asked !== 'string') {
    return refuseTarget(asked);
  }

  const given = parsePageAddress(asked);

  if (given.kind === 'invalid') {
    return refuseTarget({ kind: 'refused', reason: given.reason });
  }

  const url = rewritePageURL(asked);
  const parsed = url === null ? null : parsePageAddress(url);
  const rewritten = parsed?.kind === 'address' ? parsed.address : null;

  const recent =
    input.fresh === true || deps.settings.copyMs === 0
      ? null
      : await readRecentPage(tx, {
          transcriptID: transcript.id,
          urls: [given.address.href, ...(rewritten === null ? [] : [rewritten.href])],
          copyMs: deps.settings.copyMs,
        });

  return {
    kind: 'address',
    asked,
    given: given.address,
    rewritten,
    transcriptID: transcript.id,
    view,
    recent,
  };
}

function refuseTarget(refusal: FetchRefusal): FetchTarget {
  return { kind: 'refused', refusal };
}

async function readPageTarget(
  tx: ReadTx<WebScope>,
  pageID: string,
  transcriptID: string,
  view: PageView,
): Promise<FetchTarget> {
  const read = await readPage(tx, pageID, transcriptID);

  if (read.kind === 'page') {
    return { kind: 'page', page: read.page, view };
  }

  return refuseTarget({
    kind: 'unknown-id',
    reason:
      read.kind === 'dropped'
        ? 'nixie removed that page to make room for newer ones, so fetch it again by its URL'
        : 'that page ID is from before a fresh start or from another conversation, so fetch the page again by its URL',
  });
}

async function readAsked(
  tx: ReadTx<WebScope>,
  input: FetchInput,
  transcriptID: string,
): Promise<string | FetchRefusal> {
  if (input.linkID === undefined) {
    return input.url ?? '';
  }

  const number = parseLinkNumber(input.linkID);

  if (number === null) {
    return { kind: 'unknown-id', reason: 'that is no link ID; one reads like L12' };
  }

  const link = await readLink(tx, number);

  return link?.transcriptID === transcriptID
    ? link.url
    : {
        kind: 'unknown-id',
        reason: `L${String(number)} is no link of this conversation, so fetch the page that showed it again by its URL`,
      };
}
