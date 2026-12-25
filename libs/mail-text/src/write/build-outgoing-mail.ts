import { isMessageIDText } from './is-message-id-text.ts';
import { toMediaType } from './to-media-type.ts';

interface OutgoingFile {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

export interface OutgoingDraft {
  // the Message-ID without its angle brackets
  readonly messageID: string;
  readonly from: string;
  readonly to: readonly string[];
  readonly cc?: readonly string[];

  // Whoever sends the mail on reads them from the Bcc header, and takes it out.
  readonly bcc?: readonly string[];
  readonly subject: string;
  readonly text: string;

  // the same words as HTML, which a reader shows in place of the text
  readonly html?: string;

  // the IDs that the mail answers, nearest first, without angle brackets
  readonly references: readonly string[];

  // the files the mail carries
  readonly files: readonly OutgoingFile[];

  readonly sentAtMs: number;
}

// Every part travels in base64, which holds no hyphen, so no part can end another.
const BOUNDARY = '=_mail-part';

// A line of a header may hold 998 characters, so a long value goes on over folded lines.
const FOLD = '\r\n ';

// Builds the RFC 5322 message of a send, or null when an address or an ID that a header would carry
// is not printable ASCII, because the headers go out as Latin-1 and a character past it would change
// the address or end the header. The text travels in base64, so no line of it needs care.
export function buildOutgoingMail(draft: OutgoingDraft): Uint8Array | null {
  const isSafe =
    isAddress(draft.from) &&
    draft.to.length > 0 &&
    [...draft.to, ...(draft.cc ?? []), ...(draft.bcc ?? [])].every((address) =>
      isAddress(address),
    ) &&
    [draft.messageID, ...draft.references].every((id) => isMessageIDText(id));

  if (!isSafe) {
    return null;
  }

  const answered = draft.references.map((id) => `<${id}>`);
  const [nearest] = answered;

  const headers = [
    `Message-ID: <${draft.messageID}>`,
    `Date: ${new Date(draft.sentAtMs).toUTCString()}`,
    `From: ${draft.from}`,
    `To: ${draft.to.join(`,${FOLD}`)}`,
    ...buildAddressHeader('Cc', draft.cc ?? []),
    ...buildAddressHeader('Bcc', draft.bcc ?? []),
    `Subject: ${buildSubjectHeader(draft.subject)}`,
    ...(nearest === undefined
      ? []
      : [`In-Reply-To: ${nearest}`, `References: ${answered.toReversed().join(FOLD)}`]),
    'MIME-Version: 1.0',
  ];

  const text = buildWords(draft);

  if (draft.files.length === 0) {
    return buildRaw([...headers, ...text]);
  }

  return buildRaw([
    ...headers,
    `Content-Type: multipart/mixed; boundary="${BOUNDARY}"`,
    '',
    `--${BOUNDARY}`,
    ...text,
    ...draft.files.flatMap((file) => buildFilePart(file)),
    `--${BOUNDARY}--`,
  ]);
}

const ADDRESS = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64}@[A-Za-z0-9.-]{1,253}$/u;

// One bare address, with nothing that starts another address or another header.
function isAddress(value: string): boolean {
  return ADDRESS.test(value);
}

function buildAddressHeader(name: string, addresses: readonly string[]): string[] {
  return addresses.length === 0 ? [] : [`${name}: ${addresses.join(`,${FOLD}`)}`];
}

// A reader decodes words that open so, and would show others than were written.
const ENCODED_START = '=?';

function buildSubjectHeader(subject: string): string {
  const clean = subject.replaceAll(/[\r\n]+/gu, ' ');

  if (/^[ -~]*$/u.test(clean) && !clean.includes(ENCODED_START) && clean.length < 900) {
    return clean;
  }

  // A reader takes an encoded word of up to 75 bytes, which holds ten characters of any script.
  return (clean.match(/.{1,10}/gsu) ?? [])
    .map((words) => `=?utf-8?B?${Buffer.from(words, 'utf8').toString('base64')}?=`)
    .join(FOLD);
}

const WORDS_BOUNDARY = '=_words-part';

// The text alone, or the text and its HTML, of which a reader shows the last that it can.
function buildWords(draft: Pick<OutgoingDraft, 'text' | 'html'>): string[] {
  const text = buildWordsPart('text/plain', draft.text);

  return draft.html === undefined
    ? text
    : [
        `Content-Type: multipart/alternative; boundary="${WORDS_BOUNDARY}"`,
        '',
        `--${WORDS_BOUNDARY}`,
        ...text,
        `--${WORDS_BOUNDARY}`,
        ...buildWordsPart('text/html', draft.html),
        `--${WORDS_BOUNDARY}--`,
      ];
}

function buildWordsPart(type: string, words: string): string[] {
  return [
    `Content-Type: ${type}; charset=utf-8`,
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64Lines(Buffer.from(words, 'utf8')),
  ];
}

function encodeBase64Lines(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString('base64')
    .replaceAll(/(?<line>.{76})/gu, '$<line>\r\n');
}

function buildRaw(lines: readonly string[]): Uint8Array {
  const split = lines.indexOf('');
  const head = lines.slice(0, split).join('\r\n');
  const body = lines.slice(split + 1).join('\r\n');

  return Buffer.from(`${head}\r\n\r\n${body}\r\n`, 'latin1');
}

// A part's lines open with a blank line that ends the part before it, so each part follows the
// boundary line of the last.
function buildFilePart(file: OutgoingFile): string[] {
  const name = buildParameterValue(file.name);

  return [
    `--${BOUNDARY}`,
    `Content-Type: ${toMediaType(file.mediaType)}; name=${name}`,
    `Content-Disposition: attachment; filename=${name}`,
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64Lines(file.bytes),
  ];
}

// The last characters of a file name, as many as fit on one header line in any script.
const LONGEST_NAME = /.{0,150}$/su;

// A file name as a header parameter: quoted when plain printable ASCII, else an encoded word. A long
// one keeps its end, which says what kind of file it is.
function buildParameterValue(whole: string): string {
  const name = LONGEST_NAME.exec(whole)?.[0] ?? '';

  return /^[ !#-[\]-~]*$/u.test(name) && !name.includes(ENCODED_START)
    ? `"${name}"`
    : `"=?utf-8?B?${Buffer.from(name, 'utf8').toString('base64')}?="`;
}
