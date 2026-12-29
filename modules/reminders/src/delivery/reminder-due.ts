import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { formatArrival } from './format-arrival.ts';

const HANDLING =
  'nixie itself sends its name to each phone that has notices on, and holds it through quiet hours, so send no notice for it. You can handle this now, hand it to a task, set another for later, or snooze or skip it.';

// What a reminder says when it comes. Both words are null when they can't be read, setFor is the time
// it was set for, and late says how late it comes, or null when it is on time.
export const reminderDue = threads.messages.type({
  value: z.object({
    name: field.modelText().nullable(),
    note: field.modelText().nullable(),
    setFor: z.string(),
    late: z.string().nullable(),
  }),
  pickShownAs: () => 'reminder',
  formatWords: (shown) => `${formatArrival(shown)}\n${HANDLING}`,
  formatUserWords: formatArrival,
});
