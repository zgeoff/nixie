import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const renewalFieldsSchema = z.object({
  ref: z.string().min(1),
  version: z.number().int().positive(),
  isUnsure: z.boolean(),
  isEnded: z.boolean(),
});

const renewalClearSchema = z.object({ renewal: renewalFieldsSchema });

export type RenewalClear = z.output<typeof renewalFieldsSchema>;

// What a renewal's event says: that it was sent, or that the provider's answer settled it.
export function parseRenewalClear(eventKind: string, clear: unknown): RenewalClear {
  return parseStored(eventKind, renewalClearSchema, clear).renewal;
}
