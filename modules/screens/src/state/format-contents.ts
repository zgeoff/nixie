import type { RegionContent } from './list-region-contents.ts';

export function formatContents(placed: readonly RegionContent[]): string {
  return JSON.stringify(placed);
}
