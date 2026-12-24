import type { SubjectID } from '@heynixie/kernel';

// A page as nixie keeps it, its links as tags.
export interface StoredPage {
  readonly pageID: SubjectID<'web.page'>;

  // where the fetch ended
  readonly url: string;
  readonly status: number;
  readonly contentType: string | null;
  readonly isTruncated: boolean;
  readonly blocked: string | null;
  readonly parts: readonly string[];
}

// A page as an attempt read it, with a mark where each link ends.
export interface ReadPage {
  // Where the fetch ended, less any secret that nixie knows.
  readonly url: string;

  // The same as nixie sent it, which nixie keeps only a fingerprint of.
  readonly finalURL: string;

  // The URL that nixie sent, before any redirect.
  readonly sentURL: string;
  readonly status: number;
  readonly contentType: string | null;
  readonly isTruncated: boolean;
  readonly blocked: string | null;
  readonly text: string;
  readonly links: readonly string[];
}
