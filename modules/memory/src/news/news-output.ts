import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const newsOutput = z.object({
  itemID: field.id('memory.item'),
  shortID: z.string(),
  change: z.enum(['remembered', 'edited', 'retired', 'restored', 'ended', 'forgotten']),

  // the last version that changed the words, or null for a forgotten item
  wordsVersion: z.int().nullable(),

  // the item as it reads now, or null for one that is forgotten or can't be read
  text: z.string().nullable(),

  // where the words came from, or null when there are none to read
  provenance: z.enum(['owner', 'untrusted']).nullable(),
  by: z.enum(['owner', 'assistant', 'end-time']),
  threadID: field.id('threads.thread').nullable(),
});

export type NewsItem = z.infer<typeof newsOutput>;
