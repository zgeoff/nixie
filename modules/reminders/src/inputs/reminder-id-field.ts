import { field } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';

const missingID = 'set reminderID to the ID that reminders_set or reminders_list returned';
const idMeta = field.id('reminders.reminder').meta();

invariant(idMeta !== undefined, 'a field ID carries its metadata');

// A refinement, not a length rule, so an empty ID gets a sentence that says what to do, and the
// schema the model sees has no minLength.
export const reminderIDField = z
  .string({ error: missingID })
  .refine((value) => value.length > 0, { error: missingID })
  .meta(idMeta)
  .brand<'reminders.reminder'>()
  .describe("The reminder's ID, as reminders_set or reminders_list gives it.");
