import type { ValueForm } from './build-value-forms.ts';
import { resolvePatternSet } from './resolve-pattern-set.ts';
import type { PatternSet } from './resolve-pattern-set.ts';

const removedMarker = '[secret removed]';
const markerBytes = Buffer.from(removedMarker, 'utf8');

// Replaces each occurrence of any form with the marker. Where 2 forms start at the same place, the
// longer match is scrubbed whole.
export function scrubBytes(bytes: Uint8Array, forms: readonly ValueForm[]): Uint8Array {
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // latin1 reads each byte as one character, so an index into the text is an index into the bytes
  const text = source.toString('latin1');
  const ahead = collectFirstMatches(text, resolvePatternSet(forms));
  const parts: Buffer[] = [];
  let position = 0;

  // ahead holds each pattern's next match, nearest first. A match that starts before the end of the
  // last scrub is found again from there, so a text is read about once per pattern.
  for (;;) {
    const [nearest] = ahead;

    if (nearest === undefined) {
      break;
    }

    if (nearest.index < position) {
      popFound(ahead);

      const next = findMatch(text, nearest.pattern, position);

      if (next !== null) {
        pushFound(ahead, next);
      }

      continue;
    }

    parts.push(source.subarray(position, nearest.index), markerBytes);

    position = nearest.index + nearest.length;
  }

  if (parts.length === 0) {
    return bytes;
  }

  parts.push(source.subarray(position));

  return Buffer.concat(parts);
}

// A pattern's next match.
interface Found {
  readonly pattern: RegExp;
  readonly index: number;
  readonly length: number;
}

// The first match of each pattern in a group that matches somewhere. No pattern of a group matches
// before the group's own first match, so each pattern starts there. An encoded group finds only the
// bare value in a text with no % and no +, which the value's own form finds too.
function collectFirstMatches(text: string, set: PatternSet): Found[] {
  const ahead: Found[] = [];
  const hasEncoding = text.includes('%') || text.includes('+');

  for (const group of set.groups) {
    if (group.isEncoded && !hasEncoding) {
      continue;
    }

    group.any.lastIndex = 0;

    const hit = group.any.exec(text);

    if (hit === null) {
      continue;
    }

    for (const pattern of group.patterns) {
      const found = findMatch(text, pattern, hit.index);

      if (found !== null) {
        pushFound(ahead, found);
      }
    }
  }

  return ahead;
}

// The first match at or after from that isn't empty.
function findMatch(text: string, pattern: RegExp, from: number): Found | null {
  for (let start = from; start <= text.length;) {
    pattern.lastIndex = start;

    const match = pattern.exec(text);

    if (match === null) {
      return null;
    }

    if (match[0] !== '') {
      return { pattern, index: match.index, length: match[0].length };
    }

    start = match.index + 1;
  }

  return null;
}

// ahead is a binary heap: the nearest match first, and of 2 at one place, the longer.
function pushFound(ahead: Found[], found: Found): void {
  ahead.push(found);

  let index = ahead.length - 1;

  while (index > 0) {
    const parent = (index - 1) >> 1;

    if (!isBefore(found, ahead[parent] ?? found)) {
      break;
    }

    swapFound(ahead, index, parent);

    index = parent;
  }
}

function isBefore(first: Found, second: Found): boolean {
  return (
    first.index < second.index || (first.index === second.index && first.length > second.length)
  );
}

function swapFound(ahead: Found[], first: number, second: number): void {
  const held = ahead[first];
  const other = ahead[second];

  if (held === undefined || other === undefined) {
    return;
  }

  ahead[first] = other;
  ahead[second] = held;
}

function popFound(ahead: Found[]): void {
  const last = ahead.pop();

  if (last === undefined || ahead.length === 0) {
    return;
  }

  ahead[0] = last;

  let index = 0;

  for (;;) {
    const left = index * 2 + 1;
    let nearest = index;

    for (const child of [left, left + 1]) {
      const candidate = ahead[child];
      const current = ahead[nearest];

      if (candidate !== undefined && current !== undefined && isBefore(candidate, current)) {
        nearest = child;
      }
    }

    if (nearest === index) {
      return;
    }

    swapFound(ahead, index, nearest);

    index = nearest;
  }
}
