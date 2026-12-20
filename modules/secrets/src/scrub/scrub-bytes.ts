import { buildLiteralPattern } from './build-literal-pattern.ts';
import type { ValueForm } from './build-value-forms.ts';

const removedMarker = '[secret removed]';
const markerBytes = Buffer.from(removedMarker, 'utf8');

// Replaces each occurrence of any form with the marker. Where 2 forms start at the same place, the
// longer match is scrubbed whole.
export function scrubBytes(bytes: Uint8Array, forms: readonly ValueForm[]): Uint8Array {
  const patterns = readPatterns(forms);
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // latin1 reads each byte as one character, so an index into the text is an index into the bytes
  const text = source.toString('latin1');
  const parts: Buffer[] = [];
  let position = 0;

  while (position < source.length) {
    const found = findNearest(text, patterns, position);

    if (found === null) {
      break;
    }

    parts.push(source.subarray(position, found.index), markerBytes);

    position = found.index + found.length;
  }

  if (parts.length === 0) {
    return bytes;
  }

  parts.push(source.subarray(position));

  return Buffer.concat(parts);
}

// A scrub of many texts calls this once per text with the same forms, so each list of forms
// compiles its patterns once
const compiled = new WeakMap<readonly ValueForm[], readonly RegExp[]>();

function readPatterns(forms: readonly ValueForm[]): readonly RegExp[] {
  const known = compiled.get(forms);

  if (known !== undefined) {
    return known;
  }

  const patterns = forms
    .filter((form) => form !== '')
    .map((form) => {
      const pattern = typeof form === 'string' ? buildLiteralPattern(form) : form;

      return makeGlobal(pattern);
    });

  compiled.set(forms, patterns);

  return patterns;
}

function makeGlobal(pattern: RegExp): RegExp {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;

  const global = new RegExp(pattern.source, flags);

  return global;
}

interface Found {
  readonly index: number;
  readonly length: number;
}

function findNearest(text: string, patterns: readonly RegExp[], from: number): Found | null {
  let nearest: Found | null = null;

  for (const pattern of patterns) {
    pattern.lastIndex = from;

    const match = pattern.exec(text);

    if (match === null || match[0] === '') {
      continue;
    }

    const isBetter =
      nearest === null ||
      match.index < nearest.index ||
      (match.index === nearest.index && match[0].length > nearest.length);

    if (isBetter) {
      nearest = { index: match.index, length: match[0].length };
    }
  }

  return nearest;
}
