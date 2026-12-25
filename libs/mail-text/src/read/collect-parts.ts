import { decodeBodyBytes } from '../decode/decode-body-bytes.ts';
import { decodeBodyText } from '../decode/decode-body-text.ts';
import { decodeHeaderWords } from '../decode/decode-header-words.ts';
import type { ParsedAttachment } from '../types.ts';
import { toMediaType } from '../write/to-media-type.ts';
import { cleanAttachmentName } from './clean-attachment-name.ts';
import { parseContentType } from './parse-content-type.ts';
import { parseHeaders } from './parse-headers.ts';
import { splitMessage } from './split-message.ts';

export interface MailParts {
  readonly texts: readonly string[];

  // the HTML of each HTML part as it came, which a sandbox reads
  readonly htmls: readonly string[];
  readonly attachments: readonly ParsedAttachment[];
}

// Parts nest at most this deep. A part inside the deepest one is left out.
const MOST_DEPTH = 20;

// RFC 2046 allows no longer one, and a huge boundary makes a pattern that no engine takes.
const MOST_BOUNDARY_CHARS = 70;

// Walks a message or a part of one, and gathers its plain texts, its HTML texts and its
// attachments. The input is the latin1 reading of the raw bytes.
export function collectParts(raw: string, depth = 0): MailParts {
  const split = splitMessage(raw);
  const headers = parseHeaders(split.head);
  const contentType = parseContentType(headers.get('content-type')?.[0]);
  const boundary = contentType.parameters.get('boundary');

  if (
    contentType.type.startsWith('multipart/') &&
    boundary !== undefined &&
    boundary.length <= MOST_BOUNDARY_CHARS
  ) {
    return depth < MOST_DEPTH
      ? collectMultipart(split.body, boundary, depth + 1)
      : { texts: [], htmls: [], attachments: [] };
  }

  const disposition = parseContentType(headers.get('content-disposition')?.[0]);
  const name = disposition.parameters.get('filename') ?? contentType.parameters.get('name') ?? null;
  const encoding = headers.get('content-transfer-encoding')?.[0] ?? '7bit';
  const isWords = ['', 'text/plain', 'text/html'].includes(contentType.type);

  if (name !== null || disposition.type === 'attachment' || !isWords) {
    const content = new Uint8Array(decodeBodyBytes(split.body, encoding));

    return {
      texts: [],
      htmls: [],
      attachments: [
        {
          name: cleanAttachmentName(decodeHeaderWords(name ?? '')),
          mediaType: toMediaType(contentType.type),
          content,
        },
      ],
    };
  }

  const charset = contentType.parameters.get('charset') ?? 'utf8';
  const text = decodeBodyText(split.body, encoding, charset);

  return contentType.type === 'text/html'
    ? { texts: [], htmls: [text], attachments: [] }
    : { texts: [text], htmls: [], attachments: [] };
}

// The parts after these are left out, because a mail can hold a million empty ones.
const MOST_PARTS = 1000;

function collectMultipart(body: string, boundary: string, depth: number): MailParts {
  const escaped = boundary.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

  // the capture holds the closing mark of a boundary line, so the text after the closing boundary,
  // which is no part, is told apart from a part
  const pieces = body.split(
    new RegExp(`(?:^|\\r?\\n)--${escaped}(--)?[ \\t]*(?:\\r?\\n|$)`, 'u'),
    2 * MOST_PARTS + 1,
  );

  const parts: MailParts[] = [];
  let count = 0;

  // the first piece is the preamble, and each boundary line gives a closing mark and a piece
  for (let index = 1; index < pieces.length && count < MOST_PARTS; index += 2) {
    if (pieces[index] === '--') {
      break;
    }

    const part = collectParts(pieces[index + 1] ?? '', depth);

    parts.push(part);

    count += part.texts.length + part.htmls.length + part.attachments.length;
  }

  return {
    texts: parts.flatMap((part) => part.texts),
    htmls: parts.flatMap((part) => part.htmls),
    attachments: parts.flatMap((part) => part.attachments),
  };
}
