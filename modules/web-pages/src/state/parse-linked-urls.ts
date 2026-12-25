import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { WEB_KINDS } from '../constants.ts';

const linkedPayload = z.object({ urls: z.array(z.string()).min(1) });

export function parseLinkedURLs(payload: unknown): readonly string[] {
  return parseStored(WEB_KINDS.linked, linkedPayload, payload).urls;
}
