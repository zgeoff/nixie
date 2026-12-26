import { toLatin1 } from './to-latin1.ts';
import type { ByteChoice, FormPart } from './types.ts';

// Each character bare or in any escape, so a sender that escapes all, some or none is matched. A
// backslash takes a list of its own for where nothing is escaped with one: read both ways at once, a
// run of them would match in more ways than an engine can try.
export function buildEscapedParts(value: string): readonly (readonly FormPart[])[] {
  const escaped = Array.from(value, (char): FormPart => {
    const bare = char === '\\' ? [] : [toExact(toLatin1(char))];

    return { ways: [...buildJSONEscapes(char), ...buildSafeEscapes(char), ...bare] };
  });

  if (!value.includes('\\')) {
    return [escaped];
  }

  const plain = Array.from(value, (char): FormPart => ({
    ways: [...buildSafeEscapes(char), toExact(toLatin1(char))],
  }));

  return [escaped, plain];
}

type Way = readonly ByteChoice[];

function toExact(text: string): Way {
  return Array.from(text, (byte) => byte);
}

const JSON_ESCAPES: Readonly<Record<string, string>> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  '\b': 'b',
  '\f': 'f',
  '\n': 'n',
  '\r': 'r',
  '\t': 't',
};

function buildJSONEscapes(char: string): readonly Way[] {
  // JSON writes a character outside the first 65,536 as two units
  const units = [...new Uint16Array(Uint8Array.from(Buffer.from(char, 'utf16le')).buffer)];
  const numbered = units.flatMap((unit) => buildEscape(String.raw`\u`, unit, 4));
  const short = JSON_ESCAPES[char];

  return short === undefined ? [numbered] : [numbered, ['\\', short]];
}

// An escape that writes a number in hex, in either letter case.
function buildEscape(start: string, code: number, length: number): Way {
  return [...toExact(start), ...toAnyCase(code.toString(16).padStart(length, '0'))];
}

function toAnyCase(text: string): Way {
  return Array.from(text, (char) =>
    /[a-z]/iu.test(char) ? `${char.toLowerCase()}${char.toUpperCase()}` : char,
  );
}

// The escapes that begin with no backslash. They come before the bare character, because one may begin
// with it, as &amp; does.
function buildSafeEscapes(char: string): readonly Way[] {
  const bytes = Array.from(Buffer.from(char, 'utf8'), (byte) => buildEscape('%', byte, 2));

  return [bytes.flat(), ...buildHTMLEscapes(char), ...(char === ' ' ? [['+']] : [])];
}

const HTML_NAMES: Readonly<Record<string, string>> = {
  '&': 'amp',
  '<': 'lt',
  '>': 'gt',
  '"': 'quot',
  "'": 'apos',
};

function buildHTMLEscapes(char: string): readonly Way[] {
  const code = char.codePointAt(0) ?? 0;
  const decimal = String(code);
  const hex = code.toString(16);
  const name = HTML_NAMES[char];

  // some writers pad the number with zeros, as in &#039;
  const decimals = new Set([decimal, decimal.padStart(3, '0')]);
  const hexes = new Set([hex, hex.padStart(4, '0')]);

  return [
    ...(name === undefined ? [] : [['&', ...toAnyCase(name), ';']]),
    ...Array.from(decimals, (digits) => toExact(`&#${digits};`)),
    ...Array.from(hexes, (digits) => ['&', '#', 'xX', ...toAnyCase(digits), ';']),
  ];
}
