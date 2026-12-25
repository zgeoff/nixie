import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const writtenOutput = z.object({
  kind: z.literal('written'),
  itemID: field.id('memory.item'),
  shortID: z.string(),
  version: z.int(),

  // The last version that changed the text or the end time.
  wordsVersion: z.int(),
});

export const memoryRefusal = z.object({
  kind: z.enum([
    'not-found',
    'stale',
    'unknown-source',
    'text-too-long',
    'invisible-character',
    'until-passed',
    'pinned-full',
    'not-active',
    'not-retired',
    'unchanged',
    'damaged',
    'own-notes-not-allowed',
    'empty-move',
    'same-topic',
    'topic-too-long',
    'pinned-subject-move',
    'stale-items',
  ]),
  message: z.string(),
  items: z.array(field.id('memory.item')).optional(),
});
