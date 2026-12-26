import { z } from 'zod';
import { MAX_MESSAGE_CHARACTERS } from '../constants.ts';

export const messageTextField = z
  .string()
  .trim()
  .min(1, { error: `set text to the message, in 1 to ${MAX_MESSAGE_CHARACTERS} characters` })
  .max(MAX_MESSAGE_CHARACTERS, {
    error: `set text to the message, in 1 to ${MAX_MESSAGE_CHARACTERS} characters`,
  })
  .describe(`The message, up to ${MAX_MESSAGE_CHARACTERS.toLocaleString('en')} characters.`);
