import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';

// The saved copy of the item that a send is about, as its intent keeps it.
export interface SettledItem {
  readonly googleID: string;
  readonly version: string;
  readonly facts: JsonObject;
}

export const settledItem: z.ZodType<SettledItem> = z.object({
  googleID: z.string(),
  version: z.string(),
  facts: z.record(z.string(), z.json()),
});
