import { field } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';

// Words that the assistant writes, with at least one character that isn't a space.
export function buildWordsField(issue: string) {
  const meta = field.modelText().meta();

  invariant(meta !== undefined, 'model text carries its metadata');

  return z
    .string({ error: issue })
    .meta(meta)
    .refine((text) => text.trim() !== '', { error: issue });
}
