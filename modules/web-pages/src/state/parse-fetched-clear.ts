import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { WEB_KINDS } from '../constants.ts';

const fetchedClear = z.object({
  transcriptID: z.string(),
  status: z.int(),
  contentType: z.string().nullable(),
  bytes: z.int().nonnegative(),
  isTruncated: z.boolean(),

  // fingerprints
  sentKey: z.string(),
  finalKey: z.string(),
});

export type FetchedClear = z.infer<typeof fetchedClear>;

export function parseFetchedClear(clear: unknown): FetchedClear {
  return parseStored(WEB_KINDS.fetched, fetchedClear, clear);
}
