import { toLatin1 } from './to-latin1.ts';
import type { ByteChoice, FormPart } from './types.ts';

// Each character bare or in any escape, so a sender that escapes every character, only some, or only
// the reserved ones is matched. The escapes come first, because one may begin with the bare
// character, as &amp; does.
export function buildEscapedParts(value: string): readonly FormPart[] {
  return Array.from(value, (char): FormPart => {
    const bare = [...toLatin1(char)];

    const percent = Array.from(Buffer.from(char, 'utf8'), (byte) =>
      buildEscape('%', byte, 2),
    ).flat();

    // JSON and HTML leave these as they are, and an escape for each would triple the pattern
    if (/^[\w.~-]$/u.test(char)) {
      return { ways: [percent, bare] };
    }

    return {
      ways: [
        percent,
        ...buildJSONEscapes(char),
        ...buildHTMLEscapes(char),
        ...(char === ' ' ? [['+']] : []),
        bare,
      ],
    };
  });
}

type Way = readonly ByteChoice[];

// An escape that writes a number in hex, in either letter case.
function buildEscape(start: string, code: number, length: number): Way {
  return [...start, ...toAnyCase(code.toString(16).padStart(length, '0'))];
}

function toAnyCase(text: string): Way {
  return Array.from(text, (char) =>
    /[a-z]/iu.test(char) ? `${char.toLowerCase()}${char.toUpperCase()}` : char,
  );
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
  const ways: Way[] = [
    ['&', '#', ...decimal, ';'],
    ['&', '#', ...decimal.padStart(3, '0'), ';'],
    ['&', '#', 'xX', ...toAnyCase(hex), ';'],
    ['&', '#', 'xX', ...toAnyCase(hex.padStart(4, '0')), ';'],
  ];

  return name === undefined ? ways : [['&', ...toAnyCase(name), ';'], ...ways];
}
