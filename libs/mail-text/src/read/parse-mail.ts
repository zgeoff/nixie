import { decodeHeaderWords } from '../decode/decode-header-words.ts';
import type { ParsedMail } from '../types.ts';
import { collectAddresses } from './collect-addresses.ts';
import { collectParts } from './collect-parts.ts';
import { parseMailHeaders } from './parse-mail-headers.ts';

// The most of each that a mail keeps, so one mail can't fill the log. The subject fits in a header.
const MOST_WORDS_CHARS = 1_000_000;
const MOST_SUBJECT_CHARS = 1000;
const MOST_REFERENCES = 100;

// Reads a raw RFC 5322 message, whose every text came from outside nixie. A mail keeps its plain text
// and its HTML as they came, and a sandbox reads the HTML once the assistant opens the mail.
export function parseMail(raw: Uint8Array): ParsedMail {
  const latin1 = Buffer.from(raw).toString('latin1');
  const headers = parseMailHeaders(raw);
  const parts = collectParts(latin1);

  const text = parts.texts
    .filter((part) => part.trim() !== '')
    .join('\n')
    .trim();

  const html = parts.htmls.join('\n').trim();
  const subject = decodeHeaderWords(headers.get('subject')?.[0] ?? '');

  // The References header lists the oldest first.
  const answered = [
    ...collectIDs(headers.get('in-reply-to') ?? []),
    ...collectIDs(headers.get('references') ?? []).toReversed(),
  ];

  return {
    messageID: collectIDs(headers.get('message-id') ?? [])[0] ?? null,
    references: [...new Set(answered)].slice(0, MOST_REFERENCES),
    from: collectAddresses(headers.get('from') ?? [])[0] ?? '',
    to: collectAddresses(headers.get('to') ?? []),
    cc: collectAddresses(headers.get('cc') ?? []),
    subject: subject.slice(0, MOST_SUBJECT_CHARS),
    text: text.slice(0, MOST_WORDS_CHARS),
    html: html.slice(0, MOST_WORDS_CHARS),
    isCut:
      parts.isCut ||
      subject.length > MOST_SUBJECT_CHARS ||
      text.length > MOST_WORDS_CHARS ||
      html.length > MOST_WORDS_CHARS,
    attachments: parts.attachments,
  };
}

const idPattern = /<(?<id>[^<>\s]+)>/gu;
const MOST_ID_CHARS = 998;

function collectIDs(values: readonly string[]): string[] {
  return values
    .flatMap((value) => [...value.matchAll(idPattern)])
    .map((match) => match.groups?.['id'] ?? '')
    .filter((id) => id.length <= MOST_ID_CHARS);
}
