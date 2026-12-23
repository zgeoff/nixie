import { getHoldStart } from './get-hold-start.ts';
import { resolvePatternSet } from './resolve-pattern-set.ts';
import type { PatternSet } from './resolve-pattern-set.ts';
import type { ValueForm } from './types.ts';

// Replaces each occurrence of any form with its mark. Where 2 forms start at the same place, the
// longer match is scrubbed whole.
export function scrubBytes(bytes: Uint8Array, forms: readonly ValueForm[]): Uint8Array {
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const run = scrubUntil(source, forms, (text) => text.length);

  return run.parts.length === 1 && run.parts[0] === source ? bytes : Buffer.concat(run.parts);
}

export interface SettledScrub {
  // What no later byte can change, scrubbed.
  readonly settled: Uint8Array;

  // The end that could begin a form, to be read again with what comes after it.
  readonly held: Uint8Array;
}

// The same scrub for the first bytes of a text whose rest hasn't arrived. Scrubbing what is held
// together with the rest gives what one scrub of the whole text gives.
export function scrubSettledBytes(bytes: Uint8Array, forms: readonly ValueForm[]): SettledScrub {
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const run = scrubUntil(source, forms, (text, from) => getHoldStart(text, forms, from));

  return { settled: Buffer.concat(run.parts), held: source.subarray(run.end) };
}

interface ScrubRun {
  readonly parts: readonly Buffer[];

  // Where the scrub stopped.
  readonly end: number;
}

// Scrubs up to where getEnd says, which is asked again from the end of each match.
function scrubUntil(
  source: Buffer,
  forms: readonly ValueForm[],
  getEnd: (text: string, from: number) => number,
): ScrubRun {
  // latin1 reads each byte as one character, so an index into the text is an index into the bytes
  const text = source.toString('latin1');
  const ahead = collectFirstMatches(text, resolvePatternSet(forms));
  const parts: Buffer[] = [];
  let position = 0;
  let end = getEnd(text, 0);

  // ahead holds each form's next match, nearest first. A match that starts before the end of the
  // last scrub is found again from there, so a text is read about once per form.
  for (;;) {
    const [nearest] = ahead;

    if (nearest === undefined || nearest.index >= end) {
      break;
    }

    if (nearest.index < position) {
      popFound(ahead);

      const next = findMatch(text, nearest.form, position);

      if (next !== null) {
        pushFound(ahead, next);
      }

      continue;
    }

    parts.push(source.subarray(position, nearest.index), Buffer.from(nearest.form.mark.text));

    position = nearest.index + nearest.length;

    if (end < position) {
      end = getEnd(text, position);
    }
  }

  const rest = position === 0 && end === source.length ? source : source.subarray(position, end);

  parts.push(rest);

  return { parts, end };
}

// A form's next match.
interface Found {
  readonly form: ValueForm;
  readonly index: number;
  readonly length: number;
}

// The first match of each form in a group that matches somewhere. No form of a group matches before
// the group's own first match, so each form starts there. An encoded group finds only the bare value
// in a text with no escape, which the value's own form finds too.
function collectFirstMatches(text: string, set: PatternSet): Found[] {
  const ahead: Found[] = [];
  const hasEscape = /[%&+\\]/u.test(text);

  for (const group of set.groups) {
    if (group.isEncoded && !hasEscape) {
      continue;
    }

    group.any.lastIndex = 0;

    const hit = group.any.exec(text);

    if (hit === null) {
      continue;
    }

    for (const form of group.forms) {
      const found = findMatch(text, form, hit.index);

      if (found !== null) {
        pushFound(ahead, found);
      }
    }
  }

  return ahead;
}

// The first match at or after from that isn't empty.
function findMatch(text: string, form: ValueForm, from: number): Found | null {
  for (let start = from; start <= text.length;) {
    form.pattern.lastIndex = start;

    const match = form.pattern.exec(text);

    if (match === null) {
      return null;
    }

    if (match[0] !== '') {
      return { form, index: match.index, length: match[0].length };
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
