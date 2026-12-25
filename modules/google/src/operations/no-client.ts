import { z } from 'zod';

export const noClient = z.object({ kind: z.literal('no-client') });

export const NO_CLIENT_WORDS =
  'No Google client is set. Set the client of your Google project first, on the Google page.';
