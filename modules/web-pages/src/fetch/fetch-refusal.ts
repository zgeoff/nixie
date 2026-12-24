import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { pageIDSchema } from '../pages/page-id-schema.ts';

export const fetchRefusal = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('refused'),
    reason: field.outsideText(),
    host: field.outsideText().exactOptional(),
  }),
  z.object({ kind: z.literal('unknown-id'), reason: field.outsideText() }),
  z.object({
    kind: z.literal('no-part'),
    pageID: pageIDSchema,
    parts: z.int(),
  }),
  z.object({
    kind: z.literal('no-match'),
    pageID: pageIDSchema,
    parts: z.int(),
  }),
  z.object({ kind: z.literal('paused'), host: field.outsideText(), untilMs: field.time() }),
  z.object({ kind: z.literal('failed'), reason: field.outsideText() }),
]);

export type FetchRefusal = z.output<typeof fetchRefusal>;
