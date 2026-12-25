import { toMailAddress } from '../addresses/to-mail-address.ts';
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
  readonly subject: string;
  readonly text: string;

  // the IDs that the mail answers, nearest first, without angle brackets
  readonly references: readonly string[];

  // the files the mail carries
  readonly files: readonly OutgoingFile[];

  readonly sentAtMs: number;
}

// Every part travels in base64, which holds no hyphen, so no part can end another.
const BOUNDARY = 'nixie-mail-part';

// A line of a header may hold 998 characters, so a long value goes on over folded lines.
const FOLD = '\r\n ';

// Builds the RFC 5322 message of a send, or null when an address or an ID that a header would carry
// is not printable ASCII, because the headers go out as Latin-1 and a character past it would change
// the address or end the header. The text travels in base64, so no line of it needs care.
export function buildOutgoingMail(draft: OutgoingDraft): Uint8Array | null {
  const isSafe =
    isAddress(draft.from) &&
    draft.to.length > 0 &&
    draft.to.every((address) => isAddress(address)) &&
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
    `Subject: ${buildSubjectHeader(draft.subject)}`,
    ...(nearest === undefined
      ? []
      : [`In-Reply-To: ${nearest}`, `References: ${answered.join(FOLD)}`]),
    'MIME-Version: 1.0',
  ];

  const text = [
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64Lines(Buffer.from(draft.text, 'utf8')),
  ];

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

// Only the one form that every check of an address used goes into a header.
function isAddress(value: string): boolean {
  return toMailAddress(value) === value;
}

function buildSubjectHeader(subject: string): string {
  const clean = subject.replaceAll(/[\r\n]+/gu, ' ');

  if (/^[ -~]*$/u.test(clean) && clean.length < 900) {
    return clean;
  }

  return splitCharacters(clean)
    .map((words) => `=?utf-8?B?${Buffer.from(words, 'utf8').toString('base64')}?=`)
    .join(FOLD);
}

// The most characters of one encoded word, which a reader takes up to 75 bytes of.
const WORD_CHARACTERS = 10;

function splitCharacters(text: string): string[] {
  const characters = [...text];

  return Array.from({ length: Math.ceil(characters.length / WORD_CHARACTERS) }, (_, index) =>
    characters.slice(index * WORD_CHARACTERS, (index + 1) * WORD_CHARACTERS).join(''),
  );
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

// The most characters of a file name that fit on one header line in any script.
const MOST_NAME_CHARACTERS = 150;

// A file name as a header parameter: quoted when plain printable ASCII, else an encoded word. A long
// one keeps its end, which says what kind of file it is.
function buildParameterValue(whole: string): string {
  const name = [...whole].slice(-MOST_NAME_CHARACTERS).join('');

  return /^[ !#-[\]-~]*$/u.test(name)
    ? `"${name}"`
    : `"=?utf-8?B?${Buffer.from(name, 'utf8').toString('base64')}?="`;
}
