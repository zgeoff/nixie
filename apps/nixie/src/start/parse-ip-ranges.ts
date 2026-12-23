import { isIPRange } from '@heynixie/network';

// Reads addresses and networks split on commas or spaces, and returns null when any part is neither.
export function parseIPRanges(text: string): readonly string[] | null {
  const ranges = text.split(/[\s,]+/u).filter((range) => range.length > 0);

  return ranges.every((range) => isIPRange(range)) ? ranges : null;
}
