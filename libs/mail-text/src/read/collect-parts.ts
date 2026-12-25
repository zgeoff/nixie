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

  // Whether the mail holds parts that are left out.
  readonly isCut: boolean;
}

// What the walk found so far, and how many parts it may still read.
interface Walk {
  readonly texts: string[];
  readonly htmls: string[];
  readonly attachments: ParsedAttachment[];
  isCut: boolean;
  partsLeft: number;
}

// A mail can hold a million empty parts, so it is read up to this many, counted at every level together.
const MOST_PARTS = 1000;

// Walks a message, and gathers its plain texts, its HTML texts and its attachments. The input is the
// latin1 reading of the raw bytes.
export function collectParts(raw: string): MailParts {
  const walk: Walk = {
    texts: [],
    htmls: [],
    attachments: [],
    isCut: false,
    partsLeft: MOST_PARTS,
  };

  addPart(walk, raw, 0);

  return walk;
}

// Parts nest at most this deep. A part inside the deepest one is left out.
const MOST_DEPTH = 20;

// RFC 2046 allows no longer one, and a huge boundary makes a pattern that no engine takes.
const MOST_BOUNDARY_CHARS = 70;

function addPart(walk: Walk, raw: string, depth: number): void {
  const split = splitMessage(raw);
  const headers = parseHeaders(split.head);
  const contentType = parseContentType(headers.get('content-type')?.[0]);
  const boundary = contentType.parameters.get('boundary');

  if (
    contentType.type.startsWith('multipart/') &&
    boundary !== undefined &&
    boundary.length <= MOST_BOUNDARY_CHARS
  ) {
    if (depth < MOST_DEPTH) {
      addMultipart(walk, { body: split.body, boundary, depth: depth + 1 });
    } else {
      walk.isCut = true;
    }

    return;
  }

  const disposition = parseContentType(headers.get('content-disposition')?.[0]);
  const name = disposition.parameters.get('filename') ?? contentType.parameters.get('name') ?? null;
  const encoding = headers.get('content-transfer-encoding')?.[0] ?? '7bit';
  const isWords = ['', 'text/plain', 'text/html'].includes(contentType.type);

  if (name !== null || disposition.type === 'attachment' || !isWords) {
    walk.attachments.push({
      name: cleanAttachmentName(decodeHeaderWords(name ?? '')),
      mediaType: toMediaType(contentType.type),
      content: new Uint8Array(decodeBodyBytes(split.body, encoding)),
    });

    return;
  }

  const charset = contentType.parameters.get('charset') ?? 'utf8';
  const texts = contentType.type === 'text/html' ? walk.htmls : walk.texts;

  texts.push(decodeBodyText(split.body, encoding, charset));
}

interface Multipart {
  readonly body: string;
  readonly boundary: string;
  readonly depth: number;
}

function addMultipart(walk: Walk, multipart: Multipart): void {
  const escaped = multipart.boundary.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

  // the capture holds the closing mark of a boundary line, so the text after the closing boundary,
  // which is no part, is told apart from a part
  const pieces = multipart.body.split(
    new RegExp(`(?:^|\\r?\\n)--${escaped}(--)?[ \\t]*(?:\\r?\\n|$)`, 'u'),
    2 * (walk.partsLeft + 1) + 1,
  );

  // the first piece is the preamble, and each boundary line gives a closing mark and a piece
  for (let index = 1; index < pieces.length; index += 2) {
    if (pieces[index] === '--') {
      return;
    }

    if (walk.partsLeft === 0) {
      walk.isCut = true;

      return;
    }

    walk.partsLeft -= 1;

    addPart(walk, pieces[index + 1] ?? '', multipart.depth);
  }
}
