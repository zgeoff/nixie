import type { PromptID } from '@heynixie/prompts';
import { promptIDs } from '@heynixie/prompts';
import { z } from 'zod';

const storedOverrideSchema = z.object({
  parts: z.record(z.string(), z.string()),
  template: z.string().nullable(),
});

type StoredOverride = z.infer<typeof storedOverrideSchema>;

// A snapshot stored by an older release can hold an override of a prompt that nixie no longer has.
// The read drops it.
export const storedPromptsSchema = z.looseObject({
  prompts: z
    .record(z.string(), storedOverrideSchema)
    .default({})
    .transform((stored) => {
      const kept: Partial<Record<PromptID, StoredOverride>> = {};

      for (const id of promptIDs) {
        const override = stored[id];

        if (override !== undefined) {
          kept[id] = override;
        }
      }

      return kept;
    }),
});
