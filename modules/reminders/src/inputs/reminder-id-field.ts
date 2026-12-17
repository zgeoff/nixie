import { meaning } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';

const missingID = 'set reminderID to the ID that reminders.set or reminders.list returned';
const idMeta = meaning.id('reminders.reminder').meta();

invariant(idMeta !== undefined, 'a meaning ID carries its metadata');

// A refinement, not a length rule, so an empty ID gets v1's sentence and the schema the model sees
// stays as v1's, with no minLength.
export const reminderIDField = z
  .string({ error: missingID })
  .refine((value) => value.length > 0, { error: missingID })
  .meta(idMeta)
  .brand<'reminders.reminder'>()
  .describe('The reminder ID that reminders_set or reminders_list returned.');
