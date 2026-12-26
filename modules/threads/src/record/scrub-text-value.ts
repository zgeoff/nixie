import type { PastedSpan, Text } from '../messages/types.ts';

// A message's words with every known secret taken out, and its pasted spans moved to fit. A secret
// that a span holds only part of joins the span whole, so pasted words never read as typed.
export function scrubTextValue(
  value: Text | null,
  scrubText: (text: string) => string,
): Text | null {
  if (value === null) {
    return null;
  }

  const text = scrubText(value.text);

  if (text === value.text || value.pasted === undefined) {
    return { ...value, text };
  }

  const pasted: PastedSpan[] = [];

  for (const span of value.pasted) {
    const before = scrubText(value.text.slice(0, span.start));
    const after = scrubText(value.text.slice(span.end));
    const start = Math.max(countSharedStart(before, text), pasted.at(-1)?.end ?? 0);
    const end = text.length - countSharedEnd(after, text);

    if (start < end) {
      pasted.push({ start, end, source: span.source });
    }
  }

  return { ...value, text, pasted };
}

function countSharedStart(first: string, second: string): number {
  let count = 0;

  while (count < first.length && first[count] === second[count]) {
    count += 1;
  }

  return count;
}

function countSharedEnd(first: string, second: string): number {
  let count = 0;

  while (count < first.length && first.at(-1 - count) === second.at(-1 - count)) {
    count += 1;
  }

  return count;
}
