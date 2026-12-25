import { field } from '@heynixie/kernel';
import { z } from 'zod';

const detail = field.outsideText().nullable().describe("The provider's own words.");

export const searchRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-key') }),
  z.object({ kind: z.literal('started-afresh') }),
  z.object({
    kind: z.literal('rate-limited'),

    // when to search again, or absent when the provider named no time
    retryAfterMs: field.time().exactOptional(),
    detail,
  }),
  z.object({ kind: z.literal('refused'), detail }),
  z.object({ kind: z.literal('failed'), detail }),
  z.object({ kind: z.literal('no-answer') }),
]);

export type SearchRefusal = z.output<typeof searchRefusal>;
