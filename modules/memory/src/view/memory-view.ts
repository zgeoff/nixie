import type { ContentSource, JSONObject } from '@heynixie/log/records';
import type { MemoryExportRequest } from '../memory/read-memory-export';
import type {
  ForgetStatus,
  MemoryChange,
  MemoryNotice,
  MemoryOrigin,
  MemoryState,
  MemorySubject,
  NoticeEntry,
  QuoteEvidence,
  RecalledVersion,
  ShownMemorySource,
  VersionRef,
  VersionState,
} from '../types';
import type { ImageRef } from '../write/types';

export type HistoryVersion = Omit<
  RecalledVersion,
  'text' | 'evidenceQuote' | 'image' | 'model' | 'approval'
> &
  PurgeMarks &
  (
    | { readonly status: 'readable'; readonly text: string }
    | { readonly status: 'shredded' | 'unreadable' }
  );

interface PurgeMarks {
  // a purge removed the text, which the status reports as shredded
  readonly isRemoved: boolean;

  // a purge wrote this version, so its change and origin are not the owner's edit
  readonly isBridge: boolean;
}

export interface ItemHistory {
  readonly itemID: string;
  readonly state: MemoryState;
  readonly subject: MemorySubject;
  readonly versions: readonly HistoryVersion[];
}

export type ViewText =
  | { readonly status: 'readable'; readonly text: string }
  | { readonly status: 'shredded' | 'unreadable' };

export type ViewItem = ViewText & {
  readonly itemID: string;
  readonly shortID: string;
  readonly state: MemoryState;
  readonly isPinned: boolean;

  readonly subject: MemorySubject;
  readonly version: number;
  readonly origin: MemoryOrigin;
  readonly source: ContentSource;

  // a purge wrote the current version, so its origin is not the owner's edit
  readonly isBridge: boolean;
  readonly createdAt: number;
  readonly changedAt: number;

  readonly forgottenAt: number | null;

  readonly until: number | null;
};

export type ViewListState = 'active' | 'retired' | 'forgotten';

export interface ViewPageRequest {
  readonly state: ViewListState;

  readonly after?: string;

  readonly limit?: number;

  readonly subjects?: readonly MemorySubject[];
}

export interface ViewPage {
  readonly items: readonly ViewItem[];
  readonly next: string | null;
}

export type ViewMatch = ViewItem & {
  readonly score?: number;
  readonly similarity?: number;
};

export interface ViewMatches {
  readonly items: readonly ViewMatch[];
  readonly searchMode: 'hybrid' | 'keyword' | 'keyword-fallback';
}

export interface PinnedCoreView {
  readonly items: readonly ViewItem[];
  readonly tokens: number;
  readonly budget: number;
}

export type EvidenceMessage =
  | { readonly status: 'readable'; readonly text: string }
  | { readonly status: 'shredded' | 'unreadable' | 'missing' };

export interface ViewEvidence extends QuoteEvidence {
  readonly message: EvidenceMessage | null;
}

export type ViewVersion = ViewText &
  PurgeMarks & {
    readonly version: number;
    readonly change: MemoryChange;
    readonly state: VersionState;
    readonly origin: MemoryOrigin;
    readonly source: ContentSource;
    readonly recordedAt: number;

    readonly taskID: string | null;
    readonly proposalID: string | null;

    readonly checks: JSONObject | null;
    readonly writerModel: string | null;

    // the events the version cites, which a version from before sources holds none of
    readonly sources: readonly ViewSource[];

    readonly evidenceQuote: string | null;
    readonly evidence: ViewEvidence | null;

    readonly image: ViewImage | null;
  };

// A cited event as the view opens it: the text is null once the event was forgotten or expired.
export interface ViewSource extends ShownMemorySource {
  readonly text: string | null;

  // the text runs on past what the view shows
  readonly isCut: boolean;
}

// The image a version came from, and the thread of the message that holds it.
export interface ViewImage extends ImageRef {
  readonly thread: string;
}

export type ViewItemDetail = ViewItem & { readonly versions: readonly ViewVersion[] };

export interface ForgetLoss {
  readonly evidenceMessages: number;
  readonly proposals: number;
}

export type ForgetPreview = ViewItemDetail & { readonly lost: ForgetLoss };

export interface RetiredForgetPreview {
  readonly items: readonly (ViewItem & { readonly lost: ForgetLoss })[];
  readonly hasMore: boolean;
}

export type ViewNoticeKind = 'turn' | 'run';

export interface ViewNoticeEntry extends NoticeEntry {
  readonly item: (ViewItem & { readonly change: MemoryChange }) | null;
}

export interface ViewNotice extends Omit<MemoryNotice, 'thread' | 'entries'> {
  readonly kind: ViewNoticeKind;
  readonly messageSequence: number | null;
  readonly sequence: number;
  readonly entries: readonly ViewNoticeEntry[];
}

export interface MemoryView {
  readonly readPage: (request: ViewPageRequest) => Promise<ViewPage>;

  readonly readMatchingItems: (query: string) => Promise<ViewMatches>;
  readonly readPinnedCore: () => Promise<PinnedCoreView>;

  readonly readItem: (itemID: string) => Promise<ViewItemDetail | null>;

  readonly readForgetPreview: (target: VersionRef) => Promise<ForgetPreview>;

  readonly readRetiredForgetPreview: () => Promise<RetiredForgetPreview>;

  readonly readForgetStatus: (itemIDs: readonly string[]) => Promise<ForgetStatus>;

  readonly readNotices: (thread: string) => Promise<readonly ViewNotice[]>;

  readonly readExport: (request: MemoryExportRequest) => AsyncIterable<string>;
}
