import { z } from 'zod';
import { MAX_NAME_CHARACTERS } from '../constants.ts';

export const nameField = z
  .string()
  .trim()
  .min(1, { error: `set name to a short label of 1 to ${MAX_NAME_CHARACTERS} characters` })
  .max(MAX_NAME_CHARACTERS, {
    error: `set name to a short label of 1 to ${MAX_NAME_CHARACTERS} characters`,
  });
