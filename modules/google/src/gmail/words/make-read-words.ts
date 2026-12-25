import type { PageGuest, PageReader } from '@heynixie/page-text';
import { stripLinkMarks } from '@heynixie/page-text';
import type { LinkedText } from '../../types.ts';

interface OpenOptions {
  readonly signal: AbortSignal;
}

export interface HTMLReader {
  readonly reader: PageReader;

  // Each sandbox reads one mail, and reaches nothing.
  readonly sandboxes: {
    readonly open: (options: OpenOptions) => Promise<PageGuest & AsyncDisposable>;
  };
}

// The words of a mail, each null when the mail has none of its kind.
interface MailWords {
  readonly text: string | null;
  readonly html: string | null;
}

// unsupported: HTML alone, and nixie has nothing to read it with. unreadable: its reader failed.
export type FoundWords =
  | { readonly kind: 'read'; readonly read: LinkedText }
  | { readonly kind: 'unreadable' | 'unsupported' };

export type ReadWords = (words: MailWords, signal: AbortSignal) => Promise<FoundWords>;

const MOST_TEXT_BYTES = 2 * 1024 * 1024;
const CUT_WORDS = '[nixie could read only the start of this mail.]';

// Makes what reads the words of a mail: its plain text, or else its HTML, which a sandbox takes apart.
export function makeReadWords(html: HTMLReader | null): ReadWords {
  return async (words, signal) => {
    if (words.html === null || (words.text ?? '').trim() !== '') {
      return { kind: 'read', read: { text: stripLinkMarks(words.text ?? ''), links: [] } };
    }

    if (html === null) {
      return { kind: 'unsupported' };
    }

    try {
      await using sandbox = await html.sandboxes.open({ signal });

      const read = await html.reader.readText(
        sandbox,
        {
          bytes: new TextEncoder().encode(words.html),
          contentType: 'text/html; charset=utf-8',
          url: null,
        },
        MOST_TEXT_BYTES,
        signal,
      );

      const text = read.isCut ? `${read.text}\n\n${CUT_WORDS}` : read.text;

      return { kind: 'read', read: { text, links: read.links } };
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }

      return { kind: 'unreadable' };
    }
  };
}
