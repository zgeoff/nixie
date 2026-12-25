import type { LinkedText, TagSpan } from '../links/render-linked-text.ts';

export function collectPageParts(linked: LinkedText, limitBytes: number): string[] {
  const text = linked.text;
  const parts: string[] = [];
  let start = 0;

  while (start < text.length) {
    const end = pickPartEnd(linked, start, limitBytes);

    // a character wider than a whole part takes a part of its own, so no text is lost
    const stop = end === start ? start + ((text.codePointAt(start) ?? 0) > 0xff_ff ? 2 : 1) : end;

    parts.push(text.slice(start, stop));

    start = stop;
  }

  return parts.length === 0 ? [''] : parts;
}

function pickPartEnd(linked: LinkedText, start: number, limitBytes: number): number {
  const text = linked.text;
  const fittingEnd = start + countFittingUnits(text, start, limitBytes);

  if (fittingEnd === text.length) {
    return fittingEnd;
  }

  const spanned = findTagAt(linked.tags, fittingEnd);

  // a tag that starts before this part and is wider than a whole part splits like ordinary text
  if (spanned !== null && spanned.start <= start) {
    return fittingEnd;
  }

  const end = spanned === null ? fittingEnd : spanned.start;

  return findLastBreak(linked, '\n', start, end) ?? findLastBreak(linked, ' ', start, end) ?? end;
}

// a character takes at least one byte per code unit, so the slice holds every unit that can fit,
// and the encoder stops before a character whose bytes would pass the limit
function countFittingUnits(text: string, start: number, limitBytes: number): number {
  return new TextEncoder().encodeInto(
    text.slice(start, start + limitBytes),
    new Uint8Array(limitBytes),
  ).read;
}

function findTagAt(tags: readonly TagSpan[], position: number): TagSpan | null {
  let low = 0;
  let high = tags.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const tag = tags[middle];

    if (tag === undefined || position < tag.start) {
      high = middle - 1;
    } else if (position >= tag.end) {
      low = middle + 1;
    } else {
      return tag;
    }
  }

  return null;
}

function findLastBreak(
  linked: LinkedText,
  character: string,
  start: number,
  end: number,
): number | null {
  // The search stays in the part: a page with no break would make each part search the whole text.
  let left = linked.text.slice(start, end);

  for (;;) {
    const position = start + left.lastIndexOf(character);

    if (position < start) {
      return null;
    }

    const tag = findTagAt(linked.tags, position);

    if (tag === null) {
      return position + 1;
    }

    left = left.slice(0, Math.max(0, tag.start - start));
  }
}
