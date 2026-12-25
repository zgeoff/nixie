import { z } from 'zod';

export const unknownText = z.object({ kind: z.literal('unknown-text') });
export const UNKNOWN_TEXT_WORDS = 'No text that arrived has this ID, or it was forgotten.';
