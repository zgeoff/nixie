import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const listCitingInput = z.strictObject({
  subject: field.subject().describe('The record whose citing items to list, such as a message.'),
});

export type ListCitingInput = z.infer<typeof listCitingInput>;
