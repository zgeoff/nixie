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
export interface MailWords {
  readonly text: string | null;
  readonly html: string | null;
}

export type ReadWords = (words: MailWords, signal: AbortSignal) => Promise<LinkedText | null>;

const MOST_TEXT_BYTES = 2 * 1024 * 1024;
const CUT_WORDS = '[nixie could read only the start of this mail.]';

// Makes what reads the words of a mail: its plain text, or else its HTML, which a sandbox takes apart.
// It gives null for HTML that nobody could read.
export function makeReadWords(html: HTMLReader | null): ReadWords {
  return async (words, signal) => {
    if (words.html === null || (words.text ?? '').trim() !== '') {
      return { text: stripLinkMarks(words.text ?? ''), links: [] };
    }

    if (html === null) {
      return null;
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

      return { text: read.isCut ? `${read.text}\n\n${CUT_WORDS}` : read.text, links: read.links };
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }

      return null;
    }
  };
}
