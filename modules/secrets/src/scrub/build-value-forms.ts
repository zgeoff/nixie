import type { PartHiding } from '../types.ts';
import { buildEscapedParts } from './build-escaped-parts.ts';
import { buildFormPattern } from './build-form-pattern.ts';
import { PLAIN_MARK } from './constants.ts';
import { isTooShortToScrub } from './is-too-short-to-scrub.ts';
import { toLatin1 } from './to-latin1.ts';
import type { FormPart, Mark, ValueForm } from './types.ts';

// The forms a value takes in a header, a body, a page or an error: as written, percent-encoded,
// escaped for HTML and JSON, and as base64 at each of its 3 alignments. A long number also takes
// the gaps people write it with. Lone digits never match inside a longer number.
export function buildValueForms(
  value: string,
  hide: PartHiding = 'as-text',
  mark: Mark = PLAIN_MARK,
): readonly ValueForm[] {
  if (value === '' || hide === 'never') {
    return [];
  }

  if (hide === 'as-lone-digits') {
    return [{ pattern: buildLonePattern(value), parts: [], maxLength: 0, isEncoded: false, mark }];
  }

  const digits = value.replaceAll(/[\s-]/gu, '');

  // each spelling of a number, because base64 hides the marks between the digits
  if (/^\d{12,19}$/u.test(digits)) {
    const spellings = [...new Set([digits, value])];

    // a JSON number holds about 16 digits and no leading zero, so it can spell the digits differently
    const asNumber = String(Number(digits));
    const isRespelt = asNumber !== digits && !isTooShortToScrub(asNumber);

    return [
      toForm(buildNumberParts(digits), mark),
      ...spellings.flatMap((spelling) => buildEscapedForms(spelling, mark)),
      ...spellings.flatMap((spelling) => buildBase64Forms(spelling, mark)),
      ...(value === digits ? [] : [toForm(buildBareParts(value), mark)]),
      ...(isRespelt ? [toForm(buildBareParts(asNumber), mark)] : []),
    ];
  }

  // a header loses the spaces around its value, and the rest is found with them or without
  const sent = value.trim();

  return [
    toForm(buildBareParts(sent), mark),
    ...buildEscapedForms(sent, mark),
    ...buildBase64Forms(sent, mark),
    ...buildHeaderForms(sent, mark),
  ];
}

// The hex digits of an ID, which come in one case.
const HEX_CASES = [String.raw`\da-f`, String.raw`\dA-F`];
const HYPHEN = '(?:-|%2[Dd])';
const UNDERSCORE = '(?:_|%5[Ff])';

// Each ID shape that no word can fill, so digits written beside a word or a mark are still found. A
// short ID counts only with a letter after its prefix, because pin_4821 can be a label and its PIN.
const ID_SHAPES = [
  ...HEX_CASES.flatMap((hex) => [
    {
      whole: `[${hex}]{8}(?:${HYPHEN}[${hex}]{4}){3}${HYPHEN}[${hex}]{12}`,
      start: `(?:[${hex}]|${HYPHEN}){0,35}`,
    },
    { whole: `[${hex}]{12,64}`, start: `[${hex}]{0,63}` },
  ]),
  {
    whole: `[a-z]{3}${UNDERSCORE}(?=\\d{0,3}[a-z])[\\da-z]{4}`,
    start: `[a-z]{3}${UNDERSCORE}[\\da-z]{0,3}`,
  },
];

// An escape of an ASCII mark. The escape of a percent sign is left out, because what follows it is an
// escape too, once the text is decoded.
const ESCAPED_MARK = String.raw`%(?:[01][\dA-Fa-f]|2[0-46-9A-Fa-f]|3[A-Fa-f]|40|5[B-Fb-f]|60|7[B-Fb-f])`;

// The UTF-8 bytes of a dash, a curly quote, a no-break space or a like mark, which people write beside
// an ID. Any other byte from 80 up may belong to a letter.
const WIDE_MARK = String.raw`(?:\xc2[\xa0\xa1\xa7\xab\xb7\xbb\xbf]|\xe2\x80[\x80-\xbf]|\xe3\x80[\x80-\x83\x88-\x91])`;

// What stands beside an ID is a mark or the end of the text.
const MARK = `(?:${ESCAPED_MARK}|${WIDE_MARK})`;
const BESIDE = String.raw`\dA-Za-z\x80-\xff%`;
const ID_START = `(?:(?<![${BESIDE}])|(?<=${MARK}))`;
const ID_END = `(?:(?![${BESIDE}])|(?=${MARK}))`;

// Looks back from the digits for the start of an ID that reaches past it.
const NOT_IN_ID = ID_SHAPES.map(
  (shape) => `(?<!${ID_START}(?=${shape.whole}${ID_END})${shape.start})`,
).join('');

// An escape of a mark ends in a letter or a digit that is no part of a word, as the n of a JSON line
// break does.
const ESCAPED_BEFORE = String.raw`${ESCAPED_MARK}|\\(?:[bfnrt]|u[\dA-Fa-f]{4})`;

// Beyond ASCII, the letters of 2 UTF-8 bytes count, as é does. A longer character is mostly a mark, or
// belongs to a script that puts no space between words.
const WORD_START = String.raw`(?:(?<![\dA-Za-z]|[\xc3-\xdf][\x80-\xbf])|(?<=${ESCAPED_BEFORE}))`;
const WORD_END = String.raw`(?![\dA-Za-z\xc3-\xdf]|%3\d)`;

// Each digit plain or percent-encoded, with no digit of either kind on either side, and never inside
// a whole random ID, which a cut would leave naming nothing. A value that holds another character is
// found as it is written, and one that holds a letter only as a whole word.
function buildLonePattern(value: string): RegExp {
  const digits = Array.from(value, (char) =>
    /\d/u.test(char) ? `(?:%3${char}|${char})` : RegExp.escape(toLatin1(char)),
  ).join('');

  if (/\p{L}/u.test(value)) {
    return new RegExp(`${WORD_START}${digits}${WORD_END}`, 'gu');
  }

  const plain = String.raw`(?<!%)(?<!%[\dA-Fa-f])\d`;

  return new RegExp(
    String.raw`(?=${digits})(?<!${plain}|%3\d)${NOT_IN_ID}${digits}(?!\d|%3\d)`,
    'gu',
  );
}

function toForm(parts: readonly FormPart[], mark: Mark, isEncoded = false): ValueForm {
  const longest = parts.map(
    (part) => (part.upTo ?? 1) * Math.max(...part.ways.map((way) => way.length)),
  );

  return {
    pattern: buildFormPattern(parts),
    parts,
    maxLength: longest.reduce((total, length) => total + length, 0),
    isEncoded,
    mark,
  };
}

// What people and pages put between the digits: any mark that is no letter or digit, or an encoded
// space or hyphen.
const GAP_BYTES = Array.from({ length: 256 }, (_, code) => String.fromCodePoint(code))
  .filter((byte) => !/[\dA-Za-z]/u.test(byte))
  .join('');

const GAP: FormPart = { ways: [['%', '2', '0'], ['%', '2', 'Dd'], [GAP_BYTES]], upTo: 4 };

function buildNumberParts(digits: string): readonly FormPart[] {
  const parts = Array.from(digits, (digit): FormPart => ({ ways: [['%', '3', digit], [digit]] }));

  return parts.flatMap((part, index) => (index === 0 ? [part] : [GAP, part]));
}

function buildEscapedForms(value: string, mark: Mark): readonly ValueForm[] {
  return buildEscapedParts(value).map((parts) => toForm(parts, mark, true));
}

function buildBase64Forms(value: string, mark: Mark): readonly ValueForm[] {
  return buildBase64Parts(value).map((parts) => toForm(parts, mark));
}

const leadingBytes = [0, 1, 2] as const;

// One form per alignment. A 6-bit character that the value fills only in part may be any character
// whose known bits match, because the bytes around the value fill the rest.
function buildBase64Parts(value: string): readonly (readonly FormPart[])[] {
  const bits = [...Buffer.from(value, 'utf8')]
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join('');

  return leadingBytes.map((prefixBytes) => {
    const start = prefixBytes * 8;
    const first = Math.floor(start / 6);
    const last = Math.floor((start + bits.length - 1) / 6);
    const parts: FormPart[] = [];

    for (let index = first; index <= last; index += 1) {
      parts.push({ ways: [[buildBase64Choice(bits, start, index)]] });
    }

    return parts;
  });
}

const base64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const urlSafeAlphabet = `${base64Alphabet.slice(0, 62)}-_`;

function buildBase64Choice(bits: string, start: number, index: number): string {
  // the 6 bits of this character that the value sets, and what it sets them to
  let knownMask = 0;
  let knownBits = 0;

  for (let position = 0; position < 6; position += 1) {
    const bit = bits[index * 6 + position - start];

    if (bit !== undefined) {
      knownMask |= 1 << (5 - position);
      knownBits |= (bit === '1' ? 1 : 0) << (5 - position);
    }
  }

  const chars = new Set<string>();

  for (let candidate = 0; candidate < 64; candidate += 1) {
    if ((candidate & knownMask) === knownBits) {
      chars.add(base64Alphabet[candidate] ?? '');
      chars.add(urlSafeAlphabet[candidate] ?? '');
    }
  }

  return [...chars].join('');
}

function buildBareParts(value: string): readonly FormPart[] {
  return Array.from(toLatin1(value), (byte) => ({ ways: [[byte]] }));
}

// A header gives each byte as one character, so a letter of 2 bytes reads as 2 letters there.
function buildHeaderForms(value: string, mark: Mark): readonly ValueForm[] {
  const inHeader = toLatin1(value);

  return inHeader === value
    ? []
    : [toForm(buildBareParts(inHeader), mark), ...buildEscapedForms(inHeader, mark)];
}
