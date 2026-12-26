import type { PastedSpan } from '@heynixie/threads';

// The text with each pasted or dropped part in a block of its own. The IDs come from the block ID, which
// nobody knew when the text was written, so a pasted closing tag closes nothing.
export function renderPastedText(
  text: string,
  spans: readonly PastedSpan[],
  blockID: string,
): string {
  const parts: string[] = [];
  let end = 0;

  for (const [index, span] of spans.entries()) {
    const id = index === 0 ? blockID : `${blockID}-p${String(index + 1)}`;
    const part = text.slice(span.start, span.end);

    parts.push(
      text.slice(end, span.start),
      `<${span.source} id="${id}">${part}</${span.source} id="${id}">`,
    );

    end = span.end;
  }

  return [...parts, text.slice(end)].join('');
}
