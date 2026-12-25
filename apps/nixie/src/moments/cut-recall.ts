import { z } from 'zod';
import { parseFirstLine } from './parse-first-line.ts';

const shownItem = z.object({ itemID: z.string(), version: z.int() });

// What is left of a recall without the words of any memory.
const wordlessRecall = z.object({
  items: z.array(shownItem).exactOptional(),
  lines: z.array(shownItem).exactOptional(),
  missing: z.array(z.string()).exactOptional(),
  leftOut: z.array(z.string()).exactOptional(),
  total: z.int().exactOptional(),
  after: z.string().nullable(),
});

// The IDs and versions that a recall's result shows, as JSON. null for a result that holds something
// else, which may hold the words of a memory anywhere.
export function cutRecall(result: string): string | null {
  const recall = wordlessRecall.safeParse(parseFirstLine(result));

  return recall.success ? JSON.stringify(recall.data) : null;
}
