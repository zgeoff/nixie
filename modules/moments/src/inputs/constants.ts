import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { MAX_TEXT_LENGTH, MAX_TITLE_LENGTH } from '../constants.ts';

export const momentIDField = field
  .id('moments.moment')
  .describe('The moment, by the ID that moments_find or moments_keep shows.');

export const versionField = z
  .int()
  .min(1)
  .describe(
    'The version you read, such as 2. The change is refused when the moment was edited since.',
  );

export const momentTarget = { momentID: momentIDField, version: versionField };

export const titleField = z
  .string()
  .max(MAX_TITLE_LENGTH)
  .regex(/\S/u, 'a title needs at least one word')
  .describe(
    `A short title, up to ${String(MAX_TITLE_LENGTH)} characters, such as "Agreed the budget for the trip".`,
  );

// The longest text a note or a reflection takes.
export const momentText = z
  .string()
  .max(MAX_TEXT_LENGTH)
  .regex(/\S/u, 'the text needs at least one word');

export const edgeRef = field.subject(['threads.message', 'kernel.action']);

export type EdgeRef = z.infer<typeof edgeRef>;

export const firstField = edgeRef.describe(
  'The first message or tool use of the stretch, by the ID you see on it, such as a message of this conversation.',
);

export const lastField = edgeRef.describe(
  'The last message or tool use of the stretch, by its ID. It is the first one again, or comes after it.',
);
