import type { CardPart } from '../types.ts';

// A form a scrub cuts: a literal text, or a pattern over the bytes read as latin1.
export type ValueForm = string | RegExp;

// The forms a value takes: as written, percent-encoded, escaped for HTML and JSON, and as base64 at
// each of its 3 alignments. A card's number also takes the gaps people write it with, and its short
// code never matches inside a longer number.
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
    const written = collectGroupings(digits);

    return [
      buildGappedPattern(digits),
      ...written.flatMap((form) => buildBase64Patterns(form)),
      ...(value === digits || written.includes(value) ? [] : [value]),
    ];
  }

  const escaped = [escapeHTML(value), JSON.stringify(value).slice(1, -1)].filter(
    (form) => form !== value,
  );

  return [value, ...escaped, buildPercentPattern(value), ...buildBase64Patterns(value)];
}

// Each digit plain or percent-encoded, with no digit of either kind on either side.
function buildCodePattern(code: string): RegExp {
  const digits = Array.from(code, (digit) => `(?:%3${digit}|${digit})`).join('');
  const plain = String.raw`(?<!%)(?<!%[\dA-Fa-f])\d`;

  return new RegExp(String.raw`(?<!${plain}|%3\d)${digits}(?!\d|%3\d)`, 'gu');
}

// The ways a number is written before something encodes it whole: in one run, in fours, and in the
// 4, 6 and 5 of a 15-digit card.
function collectGroupings(digits: string): readonly string[] {
  const fours = digits.match(/\d{1,4}/gu) ?? [];
  const groups = [fours, [digits.slice(0, 4), digits.slice(4, 10), digits.slice(10)]];

  return [digits, ...groups.flatMap((parts) => [parts.join(' '), parts.join('-')])];
}

// What people and pages put between the groups of a number: a space, a hyphen, a no-break space, a
// dash or a dot, plain, percent-encoded or as HTML, over the bytes read as latin1.
const GAP = String.raw`(?:[\s+.\-]|%20|%2[DdBbEe]|%C2%A0|%c2%a0|\xC2\xA0|\xE2\x80[\x80-\x95\xAF]|&nbsp;|&#160;|&#xA0;)`;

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

const base64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const urlSafeAlphabet = `${base64Alphabet.slice(0, 62)}-_`;

function buildBase64Class(bits: string, start: number, index: number): string {
  const chars = new Set<string>();

  for (let candidate = 0; candidate < 64; candidate += 1) {
    const isMatch = [0, 1, 2, 3, 4, 5].every((position) => {
      const bit = String((candidate >> (5 - position)) & 1);
      const bitIndex = index * 6 + position;

      return (
        bitIndex < start || bits[bitIndex - start] === undefined || bits[bitIndex - start] === bit
      );
    });

    if (isMatch) {
      chars.add(base64Alphabet[candidate] ?? '');
      chars.add(urlSafeAlphabet[candidate] ?? '');
    }
  }

  return `[${[...chars].map((char) => (char === '-' ? String.raw`\-` : char)).join('')}]`;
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
