import { isIPRange } from '@heynixie/network';

export function parseIPRanges(text: string): readonly string[] | null {
  const ranges = text.split(/[\s,]+/u).filter((range) => range.length > 0);

  return ranges.every((range) => isIPRange(range)) ? ranges : null;
}
