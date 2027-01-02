import { z } from 'zod';

export const keyInput = {
  key: z
    .string()
    .trim()
    .min(1)
    .regex(/^[!-~]+$/u, 'Paste the key without spaces.')
    .optional()
    .describe('The key or token to paste. Leave it out for sign-in with a code.'),
  lastDay: z.iso.date().optional().describe('The last day the key works, such as 2027-09-01.'),
};
