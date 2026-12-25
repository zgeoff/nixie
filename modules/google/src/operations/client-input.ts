import { z } from 'zod';

const MIN_SECRET_CHARS = 8;

// The log keeps no input that breaks this, so a secret pasted in the box of the ID leaves no trace.
export const clientInput = z.strictObject({
  clientID: z
    .string()
    .regex(
      /^[\w-]+\.apps\.googleusercontent\.com$/u,
      'paste the client ID, which ends in .apps.googleusercontent.com',
    )
    .describe('The ID of the OAuth client in your Google project.'),
  clientSecret: z
    .string()
    .min(MIN_SECRET_CHARS)
    .regex(/^[!-~]+$/u, 'paste the secret alone, with no space or line break in it')
    .describe('The secret of that client.'),
});
