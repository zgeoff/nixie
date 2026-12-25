import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { parsePageAddress } from '../address/parse-page-address.ts';
import type { PageAddress } from '../address/parse-page-address.ts';
import { rewritePageURL } from '../address/rewrite-page-url.ts';
import { PAGE_SHORT_ID_PREFIX, PAGE_SUBJECT_TYPE } from '../constants.ts';
import { parseLinkNumber } from '../links/parse-link-number.ts';
import { readLink } from '../links/read-link.ts';
import { readPage, readRecentPage } from '../pages/read-page.ts';
import type { PageRead } from '../pages/read-page.ts';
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
        'nixie keeps a page only for a conversation, a call or a task, and this fetch comes from none of them',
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
    input.fresh === true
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

// A forgotten page leaves nothing that tells its short ID from one that never was.
const PAGE_REASONS: Readonly<Record<Exclude<PageRead['kind'], 'page'>, string>> = {
  dropped: 'nixie removed that page to make room for newer ones, so fetch it again by its URL',
  elsewhere:
    'nixie can open no page with that ID here, because a page ID works only in the conversation, call or task that fetched the page, and only for a while, so fetch the page again by its URL',
  unknown:
    'nixie can open no page with that ID, because it was forgotten or damaged, or the ID is wrong, so fetch the page again by its URL',
};

async function readPageTarget(
  tx: ReadTx<WebScope>,
  pageID: string,
  transcriptID: string,
  view: PageView,
): Promise<FetchTarget> {
  const linkNumber = parseLinkNumber(pageID);

  if (linkNumber !== null) {
    return refuseTarget({
      kind: 'unknown-id',
      reason: `L${String(linkNumber)} is a link ID, not a page ID, so give it as linkID`,
    });
  }

  const read = await readPage(tx, pageID, transcriptID);

  return read.kind === 'page'
    ? { kind: 'page', page: read.page, view }
    : refuseTarget({ kind: 'unknown-id', reason: PAGE_REASONS[read.kind] });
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
    const given = input.linkID.trim();

    const isPageID = await probeIsPageID(tx, given);

    return {
      kind: 'unknown-id',
      reason: isPageID
        ? `${given} is a page ID, not a link ID, so give it as pageID with part or find`
        : 'that is no link ID; one reads like L12',
    };
  }

  const link = await readLink(tx, number);

  return link?.transcriptID === transcriptID
    ? link.url
    : {
        kind: 'unknown-id',
        reason: `L${String(number)} is no link of this conversation, so fetch the page that showed it again by its URL`,
      };
}

const SHORT_PAGE_ID = new RegExp(String.raw`^${PAGE_SHORT_ID_PREFIX}_\w+$`, 'u');

// Whether a text is the ID of a page: a short one, as the assistant reads it, or the whole ID of a page
// that the log holds.
async function probeIsPageID(tx: ReadTx<WebScope>, text: string): Promise<boolean> {
  if (SHORT_PAGE_ID.test(text)) {
    return true;
  }

  const state = await tx.readSubjectState({ type: PAGE_SUBJECT_TYPE, id: text });

  return state !== 'unknown';
}
