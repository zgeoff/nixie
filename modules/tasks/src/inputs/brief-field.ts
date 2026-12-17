import { z } from 'zod';
import { MAX_BRIEF_CHARACTERS } from '../constants.ts';

export const briefField = z
  .string()
  .trim()
  .min(1, {
    error: `set brief to the work the task does, in 1 to ${MAX_BRIEF_CHARACTERS} characters`,
  })
  .max(MAX_BRIEF_CHARACTERS, {
    error: `set brief to the work the task does, in 1 to ${MAX_BRIEF_CHARACTERS} characters`,
  });
