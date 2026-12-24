import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { WEB_KINDS } from '../constants.ts';

const fetchedPayload = z.object({
  url: z.string(),
  parts: z.array(z.string()).min(1),

  // the bot protection that answered in place of the page
  blocked: z.string().nullable(),
});

export type FetchedPayload = z.infer<typeof fetchedPayload>;

export function parseFetchedPayload(payload: unknown): FetchedPayload {
  return parseStored(WEB_KINDS.fetched, fetchedPayload, payload);
}
