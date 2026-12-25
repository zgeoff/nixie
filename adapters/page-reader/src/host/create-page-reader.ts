import type { PageReader, PageText } from '@heynixie/page-text';
import type { ExecStream } from '@heynixie/sandbox';
import {
  LINK_BYTES_PER_TEXT_BYTE,
  MIN_LINK_MARK_BYTES,
  PAGE_GUEST_PATH,
  PAGE_LIMITS,
} from '../constants.ts';
import { pageAnswerSchema } from '../protocol/page-answer-schema.ts';
import type { PageHead } from '../protocol/page-head-schema.ts';

export interface PageReaderPlan {
  // The name of a pinned image with Bun on its PATH.
  readonly image: string;

  // The bundled program of this package.
  readonly guestScript: Uint8Array<ArrayBuffer>;
}

// The host's half: it hands the program one page, and holds the answer to its shape.
export function createPageReader(plan: PageReaderPlan): PageReader {
  return {
    image: plan.image,
    limits: PAGE_LIMITS,
    readText: async (guest, page, maxTextBytes, signal) => {
      await guest.copyIn([{ path: PAGE_GUEST_PATH, content: plan.guestScript }], signal);

      const stream = await guest.spawn({
        // Neither file of the folder it starts in reaches it.
        argv: ['bun', '--no-env-file', '--config=/dev/null', PAGE_GUEST_PATH],
        maxMessageBytes: getMessageLimit(maxTextBytes),
      });

      const head: PageHead = { contentType: page.contentType, url: page.url, maxTextBytes };

      return readAnswer(stream, head, page.bytes, signal);
    },
  };
}

// In JSON a target is at most twice as long, with 3 characters around it, and each has a mark of at
// least 7 bytes in the text.
function getMessageLimit(maxTextBytes: number): number {
  return maxTextBytes * (LINK_BYTES_PER_TEXT_BYTE * 2 + 1) + 1024;
}

async function readAnswer(
  stream: ExecStream,
  head: PageHead,
  body: Uint8Array,
  signal: AbortSignal,
): Promise<PageText> {
  const stop = (): void => {
    void stream.stop();
  };

  signal.addEventListener('abort', stop, { once: true });

  try {
    signal.throwIfAborted();

    await stream.send(new TextEncoder().encode(JSON.stringify(head)));
    await stream.send(body);

    const messages: Uint8Array[] = [];

    for await (const message of stream.messages) {
      messages.push(message);

      if (messages.length === 2) {
        break;
      }
    }

    signal.throwIfAborted();

    const [answer, text] = messages;

    if (answer === undefined || text === undefined) {
      throw new Error('the program that reads pages ended with no answer');
    }

    return parseAnswer(answer, text, head.maxTextBytes);
  } finally {
    signal.removeEventListener('abort', stop);

    stop();
  }
}

// A page can take the program over, so nothing that it answers is taken on trust.
function parseAnswer(answer: Uint8Array, text: Uint8Array, maxTextBytes: number): PageText {
  const decoder = new TextDecoder('utf-8', { fatal: true });

  const told = pageAnswerSchema.parse(JSON.parse(decoder.decode(answer)));

  if (text.byteLength > maxTextBytes || told.links.length * MIN_LINK_MARK_BYTES > maxTextBytes) {
    throw new Error('the program that reads pages answered with more than it may');
  }

  return { ...told, text: decoder.decode(text) };
}
