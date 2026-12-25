import { decodeHeaderWords } from '../decode/decode-header-words.ts';
import type { ParsedMail } from '../types.ts';
import { collectAddresses } from './collect-addresses.ts';
import { collectParts } from './collect-parts.ts';
import { parseHeaders } from './parse-headers.ts';
import { splitMessage } from './split-message.ts';

// The most of each that a mail keeps, so one mail can't fill the log. The subject fits in a header.
const MOST_WORDS_CHARS = 1_000_000;
const MOST_SUBJECT_CHARS = 1000;

// Reads a raw RFC 5322 message, whose every text came from outside nixie. A mail keeps its plain text
// and its HTML as they came, and a sandbox reads the HTML once the assistant opens the mail.
export function parseMail(raw: Uint8Array): ParsedMail {
  const latin1 = Buffer.from(raw).toString('latin1');
  const split = splitMessage(latin1);

  // an 8-bit header holds UTF-8 bytes, which the latin1 reading splits
  const headers = parseHeaders(Buffer.from(split.head, 'latin1').toString('utf8'));
  const parts = collectParts(latin1);

  const text = parts.texts
    .filter((part) => part.trim() !== '')
    .join('\n')
    .trim();

  const html = parts.htmls.join('\n').trim();
  const parents = collectIDs(headers.get('in-reply-to') ?? []);

  // The header lists the oldest first.
  const ancestors = collectIDs(headers.get('references') ?? []).toReversed();

  return {
    messageID: collectIDs(headers.get('message-id') ?? [])[0] ?? null,
    references: [...new Set([...parents, ...ancestors])],
    from: collectAddresses(headers.get('from') ?? [])[0] ?? '',
    to: collectAddresses(headers.get('to') ?? []),
    cc: collectAddresses(headers.get('cc') ?? []),
    subject: decodeHeaderWords(headers.get('subject')?.[0] ?? '').slice(0, MOST_SUBJECT_CHARS),
    text: text.slice(0, MOST_WORDS_CHARS),
    html: html.slice(0, MOST_WORDS_CHARS),
    isCut: text.length > MOST_WORDS_CHARS || html.length > MOST_WORDS_CHARS,
    attachments: parts.attachments,
  };
}

const idPattern = /<(?<id>[^<>\s]+)>/gu;
const MOST_ID_CHARS = 998;
const MOST_IDS = 100;

function collectIDs(values: readonly string[]): string[] {
  return values
    .flatMap((value) => [...value.matchAll(idPattern).take(MOST_IDS)])
    .map((match) => match.groups?.['id'] ?? '')
    .filter((id) => id.length <= MOST_ID_CHARS)
    .slice(0, MOST_IDS);
}
