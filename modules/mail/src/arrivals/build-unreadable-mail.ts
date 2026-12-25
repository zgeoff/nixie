import { parseMail, parseMailHeaders } from '@heynixie/mail-text';
import type { ParsedMail } from '@heynixie/mail-text';

// The sender and the subject stand near the start of a mail.
const READ_BYTES = 64 * 1024;
const KEPT_HEADERS = ['message-id', 'from', 'subject'];

// What nixie keeps of a mail that it fails to read: its sender, its subject and its Message-ID, with
// words that say so.
export function buildUnreadableMail(raw: Uint8Array): ParsedMail {
  const headers = parseMailHeaders(raw.subarray(0, READ_BYTES));

  const kept = KEPT_HEADERS.flatMap((name) =>
    (headers.get(name) ?? []).slice(0, 1).map((value) => `${name}: ${value}`),
  );

  const lines = [
    ...kept,
    'content-type: text/plain; charset=utf-8',
    '',
    'nixie could not read this message, so only its sender and subject are shown.',
  ];

  return parseMail(new TextEncoder().encode(lines.join('\r\n')));
}
