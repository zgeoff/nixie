import { buildTextWindow } from './build-text-window.ts';

const FALLBACK_CHARS = 50;

// The text around the longest word of the query that it holds, because a short one such as "is" says
// little and stands inside other words. It is the start of the text when it holds none, as a match
// by meaning may.
export function pickMatchPassage(text: string, query: string): string {
  const lower = text.toLowerCase();

  const [best] = query
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '')
    .map((word) => ({ word, at: lower.indexOf(word.toLowerCase()) }))
    .filter((found) => found.at !== -1)
    .toSorted((left, right) => right.word.length - left.word.length || left.at - right.at);

  return best === undefined
    ? buildTextWindow(text, 0, Math.min(text.length, FALLBACK_CHARS))
    : buildTextWindow(text, best.at, best.at + best.word.length);
}
