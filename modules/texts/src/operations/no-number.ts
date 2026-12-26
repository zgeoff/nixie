import { z } from 'zod';

export const noNumber = z.object({ kind: z.literal('no-number') });

export const NO_NUMBER_WORDS =
  'No phone number is connected. The Texts page is where one is connected.';
