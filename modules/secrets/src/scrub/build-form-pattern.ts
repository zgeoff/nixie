import type { ByteChoice, FormPart } from './types.ts';

// The pattern that finds a form whole.
export function buildFormPattern(parts: readonly FormPart[]): RegExp {
  return new RegExp(parts.map((part) => formatPart(part)).join(''), 'gu');
}

function formatPart(part: FormPart): string {
  const ways = part.ways.map((way) => way.map((choice) => formatChoice(choice)).join(''));

  if (part.upTo !== undefined) {
    return `(?:${ways.join('|')}){0,${part.upTo}}`;
  }

  return ways.length === 1 ? ways.join('') : `(?:${ways.join('|')})`;
}

function formatChoice(choice: ByteChoice): string {
  if (choice.length === 1) {
    return formatByte(choice.codePointAt(0) ?? 0);
  }

  const codes = [...Buffer.from(choice, 'latin1')].toSorted((first, second) => first - second);
  const ranges: { first: number; last: number }[] = [];

  for (const code of codes) {
    const range = ranges.at(-1);

    if (range !== undefined && code <= range.last + 1) {
      range.last = code;
    } else {
      ranges.push({ first: code, last: code });
    }
  }

  const listed = ranges.map((range) =>
    range.first === range.last
      ? formatByte(range.first)
      : `${formatByte(range.first)}-${formatByte(range.last)}`,
  );

  return `[${listed.join('')}]`;
}

function formatByte(code: number): string {
  const char = String.fromCodePoint(code);

  return /[\dA-Za-z]/u.test(char) ? char : String.raw`\x${code.toString(16).padStart(2, '0')}`;
}
