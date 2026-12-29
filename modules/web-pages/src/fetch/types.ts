import type { Files, StagedFile } from '@heynixie/files';
import type { AttemptContext } from '@heynixie/kernel';
import type { PageGuest } from '@heynixie/page-text';
import type { PageAddress } from '../address/parse-page-address.ts';
import type { ReadPage } from '../pages/types.ts';
import type { WebOptions, WebScope, WebSettings } from '../types.ts';
import type { SitePauses } from './create-site-pauses.ts';
import type { FetchIntent } from './fetch-intent.ts';

// What of a page a call shows.
export type PageView =
  | { readonly kind: 'part'; readonly part: number }
  | { readonly kind: 'find'; readonly query: string };

interface OpenLimit {
  readonly signal: AbortSignal;
}

interface PageSandboxes {
  readonly open: (limit: OpenLimit) => Promise<PageGuest & AsyncDisposable>;
}

export interface FetchDeps extends Pick<
  WebOptions,
  'clock' | 'reader' | 'readTranscript' | 'scanText' | 'scrubText' | 'wasTyped'
> {
  readonly settings: WebSettings;
  readonly pauses: SitePauses;
  readonly files: Pick<Files, 'save' | 'stage'>;

  // Null when nixie has no sandbox to read a page in.
  readonly readers: PageSandboxes | null;
}

// What tells whether the user typed the address that a fetch started from.
export type AskedAddress = Pick<FetchIntent, 'asked' | 'wasTypedWithLogin'>;

export interface Hop {
  readonly address: PageAddress;

  // the URL that the address was read from, with any login that a redirect gave it
  readonly given: string;

  // 0 for the address that the fetch starts at
  readonly number: number;

  // the host of the address before it, or null for the first
  readonly sentBy: string | null;
}

export type FetchContext = Pick<
  AttemptContext<WebScope>,
  'action' | 'checkDestination' | 'network' | 'read' | 'signal'
>;

export type FetchFault =
  | { readonly kind: 'refused'; readonly reason: string; readonly host?: string }
  | { readonly kind: 'paused'; readonly host: string; readonly untilMs: number }
  | { readonly kind: 'failed'; readonly reason: string };

// What a site answered, with as much of the body as nixie reads.
export interface SiteReply {
  readonly kind: 'answered';

  // where the redirects ended
  readonly url: string;
  readonly status: number;
  readonly contentType: string | null;
  readonly hasBody: boolean;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly isTruncated: boolean;

  // the bot protection that answered in place of the page
  readonly blocked: string | null;

  // how long the site asked to be left alone, or null when it named no time
  readonly retryAfterMs: number | null;
}

interface BareReply {
  readonly url: string;
  readonly status: number;
  readonly contentType: string | null;
  readonly isTruncated: boolean;
  readonly blocked: string | null;
}

export type FetchEnd =
  | { readonly kind: 'page'; readonly page: ReadPage }
  | (BareReply & {
      readonly kind: 'picture';
      readonly staged: StagedFile;
      readonly width: number;
      readonly height: number;
    })
  | (BareReply & { readonly kind: 'file'; readonly staged: StagedFile })

  // a download with no usable body
  | (BareReply & { readonly kind: 'bare' })
  | FetchFault;
