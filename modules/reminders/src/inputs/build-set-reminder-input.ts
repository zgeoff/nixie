import { field } from '@heynixie/kernel';
import { z } from 'zod';
import type { ReminderAddressing, SetReminderInput } from '../types.ts';
import { CONTENT_FIELDS } from './content-fields.ts';

export function buildSetReminderInput(
  addressing: ReminderAddressing | undefined,
): z.ZodType<SetReminderInput> {
  if (addressing === undefined) {
    return z.strictObject(CONTENT_FIELDS);
  }

  return z
    .strictObject({
      ...CONTENT_FIELDS,
      threadID: field
        .id(addressing.threadSubjectType)
        .exactOptional()
        .describe(
          'The ID of the existing thread where the note arrives. Use a thread ID from threads_list.',
        ),
    })
    .meta({ required: [...Object.keys(CONTENT_FIELDS), 'threadID'] });
}
