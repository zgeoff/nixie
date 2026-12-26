import { pickTextPage } from '@heynixie/threads';
import type { MomentEntry, ToolUseEntry } from './entry-output.ts';
import { measureJSON } from './measure-json.ts';

// The entry with as much of its words as fits the bytes.
export function cutEntry(entry: MomentEntry, maxBytes: number): MomentEntry {
  if ('name' in entry) {
    return cutToolUse(entry, maxBytes);
  }

  const text = entry.text ?? '';

  const cutAt = (end: number) => {
    const pasted = (entry.pasted ?? [])
      .filter((span) => span.start < end)
      .map((span) => ({
        start: span.start,
        end: Math.min(span.end, end),
        source: span.source,
      }));

    return { ...entry, text: text.slice(0, end), pasted, isCut: true };
  };

  return cutAt(getFittingEnd(text, (end) => measureJSON(cutAt(end)), maxBytes));
}

// The input gets at most half of the room, so the result always gets some.
function cutToolUse(entry: ToolUseEntry, maxBytes: number): ToolUseEntry {
  const input = entry.input ?? '';
  const result = entry.result ?? '';
  const cutInputAt = (end: number) => ({ ...entry, input: input.slice(0, end), result: null });
  const halfBytes = Math.floor(maxBytes / 2);
  const inputEnd = getFittingEnd(input, (end) => measureJSON(cutInputAt(end)), halfBytes);

  const cutAt = (end: number) => ({
    ...entry,
    input: entry.input === null ? null : input.slice(0, inputEnd),
    result: entry.result === null ? null : result.slice(0, end),
    isCut: true,
  });

  return cutAt(getFittingEnd(result, (end) => measureJSON(cutAt(end)), maxBytes));
}

function getFittingEnd(
  text: string,
  measureBytes: (end: number) => number,
  maxBytes: number,
): number {
  const page = pickTextPage(text, 0, measureBytes, maxBytes);

  return page.kind === 'page' ? page.end : 0;
}
