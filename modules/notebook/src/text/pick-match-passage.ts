import { buildTextWindow } from './build-text-window.ts';

const FALLBACK_CHARS = 50;

// The text around the first word of the query that it holds, or its start when it holds none, as a
// match by meaning may.
export function pickMatchPassage(text: string, query: string): string {
  const lower = text.toLowerCase();

  const [first] = query
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '')
    .map((word) => ({ word, at: lower.indexOf(word.toLowerCase()) }))
    .filter((found) => found.at !== -1)
    .toSorted((left, right) => left.at - right.at);

  return first === undefined
    ? buildTextWindow(text, 0, Math.min(text.length, FALLBACK_CHARS))
    : buildTextWindow(text, first.at, first.at + first.word.length);
}
