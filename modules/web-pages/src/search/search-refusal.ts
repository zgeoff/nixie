import { field } from '@heynixie/kernel';
import { z } from 'zod';

const detail = field.outsideText().nullable().describe("The provider's own words.");

export const searchRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-key') }),
  z.object({ kind: z.literal('day-used'), today: z.iso.date(), startsAgain: z.iso.date() }),
  z.object({
    kind: z.literal('no-room'),
    period: z.enum(['day', 'week', 'month']),
    today: z.iso.date(),
    resetsOn: z.iso.date().nullable(),
  }),
  z.object({ kind: z.literal('started-afresh') }),
  z.object({ kind: z.literal('rate-limited'), detail }),
  z.object({ kind: z.literal('refused'), detail }),
  z.object({ kind: z.literal('failed'), detail }),
  z.object({ kind: z.literal('no-answer') }),
]);

export type SearchRefusal = z.output<typeof searchRefusal>;
