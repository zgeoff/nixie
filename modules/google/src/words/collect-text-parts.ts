// A link tag, such as [L4] or [L4 · example.org/x].
const TAG = /\[L\d+(?: · [^\]]{0,1000})?\]/gu;

// Cuts a text into parts of at most limitBytes each, at a line's end where it can, then at a space, and
// never inside a character or a link tag. A text with no words is one empty part.
export function collectTextParts(text: string, limitBytes: number): readonly string[] {
  const tags = [...text.matchAll(TAG)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));

  const parts: string[] = [];
  let start = 0;
  let nextTag = 0;

  while (start < text.length) {
    const fitting = start + countFittingUnits(text, start, limitBytes);

    while ((tags[nextTag]?.end ?? Infinity) <= start) {
      nextTag += 1;
    }

    const spanned = tags
      .slice(nextTag, nextTag + limitBytes)
      .find((tag) => tag.start < fitting && tag.end > fitting);

    const end = spanned !== undefined && spanned.start > start ? spanned.start : fitting;

    const stop =
      end === text.length
        ? end
        : pickBreak(text, start, end, tags.slice(nextTag, nextTag + limitBytes));

    parts.push(text.slice(start, stop));

    start = stop;
  }

  return parts.length === 0 ? [''] : parts;
}

// A character takes at least one byte for each code unit, so the slice holds every unit that can fit, and
// the encoder stops before a character whose bytes would pass the limit.
function countFittingUnits(text: string, start: number, limitBytes: number): number {
  return new TextEncoder().encodeInto(
    text.slice(start, start + limitBytes),
    new Uint8Array(limitBytes),
  ).read;
}

interface Span {
  readonly start: number;
  readonly end: number;
}

function pickBreak(text: string, start: number, end: number, tags: readonly Span[]): number {
  const part = text.slice(start, end);

  for (const mark of ['\n', ' ']) {
    const breaks = [...part.matchAll(new RegExp(mark, 'gu'))]
      .map((match) => start + match.index)
      .toReversed();

    const found = breaks.find((at) => !tags.some((tag) => at >= tag.start && at < tag.end));

    if (found !== undefined) {
      return found + 1;
    }
  }

  return end;
}
