import { buildLiteralPattern } from './build-literal-pattern.ts';
import type { ValueForm } from './build-value-forms.ts';

const removedMarker = '[secret removed]';
const markerBytes = Buffer.from(removedMarker, 'utf8');

interface Found {
  readonly index: number;
  readonly length: number;
}

// A pattern's next match, null when it has none left, or unread when it must be run again.
type Ahead = Found | null | 'unread';

// Replaces each occurrence of any form with the marker. Where 2 forms start at the same place, the
// longer match is scrubbed whole.
export function scrubBytes(bytes: Uint8Array, forms: readonly ValueForm[]): Uint8Array {
  const patterns = readPatterns(forms);
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // latin1 reads each byte as one character, so an index into the text is an index into the bytes
  const text = source.toString('latin1');
  const parts: Buffer[] = [];
  const ahead = patterns.map((): Ahead => 'unread');
  let position = 0;

  while (position < source.length) {
    const found = findNearest(text, patterns, ahead, position);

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

// Keeps each pattern's next match in ahead, and runs a pattern again only once the scrub passed the
// start of that match, so a text with many secrets is read about once per pattern. A match found
// from an earlier place that starts at or after from is the first one from there too.
function findNearest(
  text: string,
  patterns: readonly RegExp[],
  ahead: Ahead[],
  from: number,
): Found | null {
  let nearest: Found | null = null;

  for (const [index, pattern] of patterns.entries()) {
    const kept = ahead.at(index);
    const isStale = kept === undefined || kept === 'unread' || (kept !== null && kept.index < from);
    const match = isStale ? findMatch(text, pattern, from) : kept;

    ahead[index] = match;

    if (match === null || match === 'unread') {
      continue;
    }

    const isBetter =
      nearest === null ||
      match.index < nearest.index ||
      (match.index === nearest.index && match.length > nearest.length);

    if (isBetter) {
      nearest = match;
    }
  }

  return nearest;
}

// The first match at or after from. An empty match counts as none here, and the pattern runs again
// from the next place.
function findMatch(text: string, pattern: RegExp, from: number): Ahead {
  pattern.lastIndex = from;

  const match = pattern.exec(text);

  if (match === null) {
    return null;
  }

  return match[0] === '' ? 'unread' : { index: match.index, length: match[0].length };
}
