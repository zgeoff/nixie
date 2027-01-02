import { z } from 'zod';

export const keyInput = {
  key: z
    .string()
    .trim()
    .min(8, 'Paste the whole key.')
    .regex(/[^\d.+eE-]/u, 'Paste a key with more than a number.')
    .regex(/^[!-~]+$/u, 'Paste the key without spaces.')
    .optional()
    .describe('The key or token to paste. Leave it out for sign-in with a code.'),
  lastDay: z.iso.date().optional().describe('The last day the key works, such as 2027-09-01.'),
};
