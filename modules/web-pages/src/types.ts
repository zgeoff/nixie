import type {
  ActionOrigin,
  Clock,
  FeatureNetwork,
  SealedSecret,
  SubjectRef,
  WiredPort,
  WiredReadPort,
} from '@heynixie/kernel';
import type { PageReader } from '@heynixie/page-text';

// The pages and the links of one transcript last as long as it does.
interface TranscriptRef {
  readonly id: string;
}

export type ReadTranscript = WiredReadPort<
  [action: Pick<ActionOrigin, 'cause'>],
  TranscriptRef | null
>;

// Whether the user typed the whole text in the thread that the action works for.
type WasTyped = WiredReadPort<[action: Pick<ActionOrigin, 'cause'>, text: string], boolean>;

export type ReadZone = WiredReadPort<[], string>;

interface ScanFor {
  // the public shapes of keys too, and not the kept secrets alone
  readonly shapes: boolean;
  readonly isAddress?: boolean;
}

// Finds a secret in a text, and names the rule that found it.
type ScanText = (text: string, options: ScanFor) => { readonly rule: string } | null;

export type Room =
  | { readonly kind: 'room' }
  | {
      readonly kind: 'no-room';
      readonly period: 'day' | 'week' | 'month';

      // the date it works again, or null when it waits for the user
      readonly resetsOn: string | null;
    };

interface SearchCharge {
  // the search's action, which is charged once
  readonly key: string;
  readonly dollars: number;
}

// The allowance that each search is paid from.
export interface SearchAllowance {
  readonly readRoom: WiredReadPort<[dollars: number], Room>;
  readonly charge: WiredPort<[charge: SearchCharge], Room>;

  // false gives the money back
  readonly settle: WiredPort<[key: string, mayBeBilled: boolean], void>;
}

export interface SearchInput {
  readonly query: string;
  readonly limit: number;

  // the domains to keep the hits to, or none for every site
  readonly sites: readonly string[];
  readonly freshness: 'day' | 'week' | 'month' | null;
}

export interface FoundHit {
  readonly title: string;
  readonly url: string;
  readonly snippet: string | null;

  // the day the page was made or last changed, such as 2026-11-04, when the provider knows it
  readonly date: string | null;
}

export type SearchReply =
  | { readonly kind: 'hits'; readonly hits: readonly FoundHit[] }

  // the provider's own words, or null when it gave none
  | {
      readonly kind: 'rate-limited';
      readonly retryAfterMs: number | null;
      readonly detail: string | null;
    }
  | { readonly kind: 'refused'; readonly detail: string | null }
  | { readonly kind: 'failed'; readonly detail: string | null }

  // an answer that the search got, and may be billed for, in a form that nixie can't read
  | { readonly kind: 'unreadable'; readonly detail: string };

export interface SearchReach {
  readonly network: Pick<FeatureNetwork, 'fetch'>;
  readonly key: SealedSecret;
  readonly signal: AbortSignal;
}

export interface SearchProvider {
  // such as Kagi, which the Web search page shows
  readonly name: string;

  // The one address that takes a search and its key, by POST with a bearer token.
  readonly address: string;

  // what one search costs
  readonly dollars: number;

  // Rejects when the provider gives no answer.
  readonly readHits: (input: SearchInput, reach: SearchReach) => Promise<SearchReply>;
}

export interface WebSettings {
  // The most bytes of a page and of a picture. A page past it comes back cut.
  readonly pageBytes: number;
  readonly pictureBytes: number;

  // the most pixels that the longer side of a picture keeps
  readonly pictureLongEdge: number;

  // the whole of one fetch or one search, its redirects and its tries too
  readonly timeLimitMs: number;
  readonly redirects: number;

  // the most bytes of text in one part of a page
  readonly partBytes: number;

  // the most characters of a link's path that its tag shows
  readonly linkPathChars: number;

  // the most bytes of pages that one transcript keeps
  readonly transcriptBytes: number;

  // How long a stored page answers in place of a fetch. 0 turns that off.
  readonly copyMs: number;

  // How long a site is left alone that asked for a pause and named no time, the longest pause there
  // is, and the longest that a call waits out.
  readonly pauseMs: number;
  readonly mostPauseMs: number;
  readonly pauseWaitMs: number;

  // What a URL that the user typed may hold a secret in: itself alone, or where it redirects too.
  readonly typedAddressCovers: 'address' | 'redirects';
  readonly searchesADay: number;
}

export interface WebOptions {
  readonly clock: Clock;

  // Null when nixie has no sandbox to read a page in. Every fetch then refuses and says why.
  readonly reader: PageReader | null;
  readonly search: SearchProvider;
  readonly paid: SearchAllowance;
  readonly wasTyped: WasTyped;
  readonly readTranscript: ReadTranscript;

  // The user's zone, whose midnight starts a day of searches.
  readonly readZone: ReadZone;
  readonly scanText: ScanText;
  readonly scrubText: (text: string) => string;

  // Each one left out keeps its usual value.
  readonly settings?: Partial<WebSettings>;
}

// A text with the marks that the page reader leaves, and the target of each by its index.
export interface LinkedSource {
  readonly text: string;
  readonly links: readonly string[];
}

export interface PageForProgram {
  readonly subject: SubjectRef;
  readonly text: string;
  readonly isPrivate: false;
}

export interface WebTables {
  web_pages: {
    page_id: string;
    transcript_id: string;
    event_id: string;
    seq: number;
    stored_at_ms: number;
    status: number;
    content_type: string | null;
    bytes: number;
    is_truncated: number;

    // fingerprints of the URL that nixie sent and of the one where the fetch ended
    sent_key: string;
    final_key: string;

    // 1 once its words went for room, or with its transcript
    is_dropped: number;
  };
  web_links: {
    number: number;
    transcript_id: string;
    links_id: string;
    event_id: string;

    // the URL's place in the event's list
    place: number;
    url_key: string;
  };

  // one row, with the highest number that any link had
  web_last_link: { id: number; number: number };
  web_search_days: { date: string; count: number };
}

export interface WebScope {
  readonly name: 'web';
  readonly tables: WebTables;
  readonly subjects: 'web.page' | 'web.links' | 'web.search';
}
