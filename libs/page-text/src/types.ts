import type { Guest, SandboxLimits } from '@heynixie/sandbox';

// A page as its site sent it, with its content coding taken off.
export interface PageBody {
  readonly bytes: Uint8Array<ArrayBuffer>;

  // The header as sent, whose charset the text is read in. HTML is read as HTML, and any other type
  // as plain text.
  readonly contentType: string;

  // What the links resolve against, or null for a document with no address, such as a mail.
  readonly url: string | null;
}

export interface PageText {
  // A mark stands where each link ends, and names the link's target by its index in links.
  readonly text: string;
  readonly links: readonly string[];

  // The text went past the most it may hold.
  readonly isCut: boolean;
}

// The calls the reader makes on an open sandbox.
export type PageGuest = Pick<Guest, 'copyIn' | 'spawn'>;

// Takes a page apart inside a sandbox, because the page is a stranger's.
export interface PageReader {
  // What the sandbox runs from.
  readonly image: string;
  readonly limits: SandboxLimits;

  // Rejects when the program ends without an answer, or the signal aborts.
  readonly readText: (
    guest: PageGuest,
    page: PageBody,
    maxTextBytes: number,
    signal: AbortSignal,
  ) => Promise<PageText>;
}
