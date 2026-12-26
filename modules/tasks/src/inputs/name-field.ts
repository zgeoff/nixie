import { z } from 'zod';
import { MAX_NAME_CHARACTERS } from '../constants.ts';

// The characters that end a line, move the cursor or turn the direction of the text after them. A name
// stands inside sentences of messages and cards, so none of them may rewrite the words around it.
const CONTROLS = /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u;

export const nameField = z
  .string()
  .trim()
  .min(1, { error: `set name to a short label of 1 to ${MAX_NAME_CHARACTERS} characters` })
  .max(MAX_NAME_CHARACTERS, {
    error: `set name to a short label of 1 to ${MAX_NAME_CHARACTERS} characters`,
  })
  .refine((name) => !CONTROLS.test(name), {
    error: 'write name on one line, with no control character',
  });
