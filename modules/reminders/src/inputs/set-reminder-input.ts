import { field } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { dueAtMsField } from './due-at-ms-field.ts';

const RECURRENCE_FIELDS = new Set([
  'repeat',
  'recurrence',
  'rrule',
  'every',
  'interval',
  'schedule',
]);

const missingText = 'set text to the words the reminder should say';
const ownerTextMeta = field.ownerText().meta();

invariant(ownerTextMeta !== undefined, 'owner text carries its metadata');

export const setReminderInput = z.strictObject(
  {
    text: z
      .string({ error: missingText })
      .meta(ownerTextMeta)
      .refine((text) => text.trim() !== '', { error: missingText })
      .describe('What the reminder says when it comes, such as "Put the bins out".'),
    dueAtMs: dueAtMsField,
  },
  { error: (issue) => pickUnknownFieldIssue(issue) },
);

function pickUnknownFieldIssue(issue: z.core.$ZodRawIssue): string | undefined {
  if (issue.code !== 'unrecognized_keys') {
    return undefined;
  }

  const recurrence = issue.keys.find((key) => RECURRENCE_FIELDS.has(key));

  return recurrence === undefined
    ? `remove ${issue.keys.join(', ')}; set takes only text and dueAtMs`
    : `a reminder comes once; drop ${recurrence}, and for something that repeats, use a tool that takes a when`;
}
