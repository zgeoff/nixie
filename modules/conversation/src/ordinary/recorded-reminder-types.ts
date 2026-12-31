import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { AnyMessageType } from '@heynixie/threads';
import { z } from 'zod';

// Releases before 0.207.0, and the small distribution in every release with reminders, stored a due
// reminder as a message of this type, so the type stays for the posts already in a thread. Both words
// are null when they can't be read, and late is null for a reminder that came on time.
const reminderDue = threads.messages.type({
  value: z.object({
    name: field.modelText().nullable(),
    note: field.modelText().nullable(),
    setFor: z.string(),
    late: z.string().nullable(),
  }),
  pickShownAs: () => 'reminder',
  formatWords: (shown) => {
    const words =
      shown.name === null || shown.note === null
        ? ["Reminder: its words can't be read."]
        : [`Reminder: ${shown.note}`, `Name: ${shown.name}`];

    const late = shown.late === null ? '' : `, and came ${shown.late} late`;

    return [...words, `It was set for ${shown.setFor}${late}.`].join('\n');
  },
});

// The message types that nothing declares any more, each under the name its posts are stored by.
export const RECORDED_REMINDER_TYPES: ReadonlyMap<string, AnyMessageType> = new Map([
  ['reminders.due', reminderDue],
]);
