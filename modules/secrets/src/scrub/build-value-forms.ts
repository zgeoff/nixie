import type { CardPart } from '../types.ts';

// A pattern that finds more than the bare value only where it holds a % or a +, as a URL-encoded
// value does. The bare value is a form of its own, so a scrub skips this in a text with neither.
export interface EncodedForm {
  readonly encoded: RegExp;
}

// A form a scrub finds: a literal text, or a pattern over the bytes read as latin1.
export type ValueForm = string | RegExp | EncodedForm;

// The forms a value takes in a header, a body, a page or an error: as written, URL-encoded, escaped
// for HTML and JSON, and as base64 at each of its 3 alignments. A card's number also takes the gaps
// people write it with, and its short code never matches inside a longer number.
export function buildValueForms(value: string, cardPart?: CardPart): readonly ValueForm[] {
  // a card's expiry is a date that fits too many others, so nothing looks for it
  if (value === '' || cardPart === 'expiry') {
    return [];
  }

  if (cardPart === 'security-code') {
    return [buildCodePattern(value)];
  }

  const digits = value.replaceAll(/[ -]/gu, '');

  if (/^\d{12,19}$/u.test(digits)) {
    return [
      buildGappedPattern(digits),
      ...buildBase64Patterns(digits),
      ...(value === digits ? [] : [value]),
    ];
  }

  const escaped = [escapeHTML(value), JSON.stringify(value).slice(1, -1)].filter(
    (form) => form !== value,
  );

  return [
    value,
    ...escaped,
    { encoded: buildPercentPattern(value) },
    ...buildBase64Patterns(value),
  ];
}

// Each digit plain or percent-encoded, with no digit of either kind on either side.
function buildCodePattern(code: string): RegExp {
  const digits = Array.from(code, (digit) => `(?:%3${digit}|${digit})`).join('');
  const plain = String.raw`(?<!%)(?<!%[\dA-Fa-f])\d`;

  return new RegExp(String.raw`(?<!${plain}|%3\d)${digits}(?!\d|%3\d)`, 'gu');
}

// What people and pages put between the digits: any marks that are no letter or digit, over the
// bytes read as latin1, or an encoded space or hyphen.
const GAP = '(?:[^0-9A-Za-z]|%20|%2[Dd])';

function buildGappedPattern(digits: string): RegExp {
  return new RegExp(
    Array.from(digits, (digit) => `(?:%3${digit}|${digit})`).join(`${GAP}{0,4}`),
    'gu',
  );
}

const leadingBytes = [0, 1, 2] as const;

// One pattern per alignment. A 6-bit character that the value fills only in part takes a class of
// each character whose known bits match, because the bytes around the value fill the rest.
function buildBase64Patterns(value: string): readonly RegExp[] {
  const bits = [...Buffer.from(value, 'utf8')]
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join('');

  return leadingBytes.map((prefixBytes) => {
    const start = prefixBytes * 8;
    const first = Math.floor(start / 6);
    const last = Math.floor((start + bits.length - 1) / 6);
    const classes: string[] = [];

    for (let index = first; index <= last; index += 1) {
      classes.push(buildBase64Class(bits, start, index));
    }

    return new RegExp(classes.join(''), 'gu');
  });
}

const base64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const urlSafeAlphabet = `${base64Alphabet.slice(0, 62)}-_`;

function buildBase64Class(bits: string, start: number, index: number): string {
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

  return `[${[...chars].map((char) => (/[-/\\\]^]/u.test(char) ? `\\${char}` : char)).join('')}]`;
}

function escapeHTML(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// Each character as it is or percent-encoded, with the hex in either case, so a sender that encodes
// every character, only some, or only the reserved ones is matched. A space is also a plus. A bare
// character is written as its UTF-8 bytes read as latin1, the text every scrub matches against.
function buildPercentPattern(value: string): RegExp {
  const source = Array.from(value, (char) => {
    const bytes = Buffer.from(char, 'utf8');

    const encoded = [...bytes]
      .map((byte) => `%${buildHexClasses(byte.toString(16).padStart(2, '0'))}`)
      .join('');

    const bare = escapePattern(bytes.toString('latin1'));

    return char === ' ' ? `(?:${encoded}|\\+| )` : `(?:${bare}|${encoded})`;
  }).join('');

  return new RegExp(source, 'gu');
}

function buildHexClasses(hex: string): string {
  return hex.replaceAll(/[\da-f]/giu, (digit) => `[${digit.toLowerCase()}${digit.toUpperCase()}]`);
}

function escapePattern(text: string): string {
  return text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);
}
