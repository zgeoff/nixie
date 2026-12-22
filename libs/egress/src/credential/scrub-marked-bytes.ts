import type { MarkedForm } from './build-guarded-forms';
import { buildLiteralPattern } from './build-literal-pattern';

type FormToCut = Pick<MarkedForm, 'form' | 'marker'>;

// Replaces each occurrence of any form with its own marker. Where 2 forms start at the same place,
// the longer match is cut whole.
export function scrubMarkedBytes(bytes: Uint8Array, marked: readonly FormToCut[]): Uint8Array {
  const needles = readNeedles(marked);
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // latin1 reads each byte as one character, so an index into the text is an index into the bytes
  const text = source.toString('latin1');
  const parts: Buffer[] = [];
  let position = 0;

  while (position < source.length) {
    const found = findNearest(text, needles, position);

    if (found === null) {
      break;
    }

    parts.push(source.subarray(position, found.index), found.marker);

    position = found.index + found.length;
  }

  if (parts.length === 0) {
    return bytes;
  }

  parts.push(source.subarray(position));

  return Buffer.concat(parts);
}

interface Needle {
  readonly pattern: RegExp;
  readonly marker: Buffer;
}

// A scrub of an object calls this once per string with the same forms, so each list of forms
// compiles its patterns once
const compiled = new WeakMap<readonly FormToCut[], readonly Needle[]>();

function readNeedles(marked: readonly FormToCut[]): readonly Needle[] {
  const known = compiled.get(marked);

  if (known !== undefined) {
    return known;
  }

  const needles = marked
    .filter((entry) => entry.form !== '')
    .map((entry) => {
      const pattern = typeof entry.form === 'string' ? buildLiteralPattern(entry.form) : entry.form;

      return { pattern: makeGlobal(pattern), marker: Buffer.from(entry.marker, 'utf8') };
    });

  compiled.set(marked, needles);

  return needles;
}

function makeGlobal(pattern: RegExp): RegExp {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;

  return new RegExp(pattern.source, flags);
}

function findNearest(
  text: string,
  needles: readonly Needle[],
  from: number,
): { readonly index: number; readonly length: number; readonly marker: Buffer } | null {
  let nearest: { index: number; length: number; marker: Buffer } | null = null;

  for (const needle of needles) {
    needle.pattern.lastIndex = from;

    const match = needle.pattern.exec(text);

    if (match === null || match[0] === '') {
      continue;
    }

    const isBetter =
      nearest === null ||
      match.index < nearest.index ||
      (match.index === nearest.index && match[0].length > nearest.length);

    if (isBetter) {
      nearest = { index: match.index, length: match[0].length, marker: needle.marker };
    }
  }

  return nearest;
}
