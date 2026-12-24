import { z } from 'zod';
import type { ResultPage } from '../reads/read-result-page.ts';

const RESULT = z.object({
  actionID: z.string(),
  name: z.string(),
  atMs: z.number(),
  text: z.string().nullable(),
  isCut: z.boolean(),
});

const PAGE = z.object({ results: z.array(RESULT), next: z.string().nullable() });

// Reads the value of an action that listed results, and throws on any other.
export function parseResultPage(value: unknown): ResultPage {
  return PAGE.parse(value);
}
