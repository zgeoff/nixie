import { z } from 'zod';

export const skillNameInput = z
  .string()
  .describe('The name of a skill on your skill list, such as invoice-format.');
