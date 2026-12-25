import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const writtenOutput = z.object({
  kind: z.literal('written'),
  itemID: field.id('memory.item'),
  shortID: z.string(),
  version: z.int(),
});

export const memoryRefusal = z.object({
  code: z.enum([
    'NOT_FOUND',
    'STALE_VERSION',
    'UNKNOWN_SOURCE',
    'TEXT_TOO_LONG',
    'INVISIBLE_CHARACTER',
    'UNTIL_PASSED',
    'PINNED_CORE_FULL',
    'NOT_ACTIVE',
    'NOT_RETIRED',
    'UNCHANGED',
    'DAMAGED',
    'OWN_NOTES_NOT_ALLOWED',
  ]),
  message: z.string(),
});
