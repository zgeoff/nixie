import { field } from '@heynixie/kernel';
import { z } from 'zod';

const hit = z.object({
  linkID: z.string(),
  title: field.outsideText(),
  url: field.outsideText(),
  snippet: field.outsideText().nullable(),
  date: z.iso.date().exactOptional(),
});

export const searchOutput = z.object({ hits: z.array(hit) });

export type SearchOutput = z.output<typeof searchOutput>;
