// A form a scrub cuts: a literal text, or a pattern over the bytes read as latin1.
export type ValueForm = string | RegExp;

// What a guarded value is: a text, which any run of text can hold; a card's number, which is a text
// that the minimum length never leaves out, because its digits are always worth cutting; or a card's
// code, whose 3 or 4 digits sit in many other numbers.
export type GuardedKind = 'text' | 'card_number' | 'card_code';

// The forms a value takes in a header, a body, a page or an error: as written, URL-encoded in each
// way a sender writes it, escaped for HTML and JSON, and as base64 at each of its 3 alignments. A
// card's code takes only the forms with no digit beside them.
export function buildValueForms(value: string, kind: GuardedKind = 'text'): readonly ValueForm[] {
  if (value === '') {
    return [];
  }

  if (kind === 'card_code') {
    return [buildCardCodePattern(value)];
  }

  const escaped = [escapeHTML(value), JSON.stringify(value).slice(1, -1)].filter(
    (form) => form !== value,
  );

  return [value, ...escaped, buildPercentPattern(value), ...buildBase64Patterns(value)];
}

// A digit that no escape such as `%22` makes part of, so the 2 of `%22` is no digit here
const plainDigit = String.raw`(?<!%)(?<!%[0-9A-Fa-f])\d`;

// Each digit as it is or percent-encoded, with no digit, plain or encoded, before or after it
function buildCardCodePattern(code: string): RegExp {
  const digits = Array.from(code, (digit) =>
    /^\d$/u.test(digit) ? `(?:%3${digit}|${digit})` : escapePattern(digit),
  ).join('');

  return new RegExp(String.raw`(?<!${plainDigit}|%3\d)${digits}(?!\d|%3\d)`, 'gu');
}

function escapePattern(text: string): string {
  return text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);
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
