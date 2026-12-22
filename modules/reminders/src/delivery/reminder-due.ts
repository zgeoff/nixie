import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';

// What a reminder says when it comes, with v1's words under it for one that comes late.
export const reminderDue = threads.messages.type({
  value: z.object({ text: field.ownerText(), late: z.string().nullable() }),
  pickShownAs: () => 'reminder',
  formatWords: (shown) => (shown.late === null ? shown.text : `${shown.text}\n\n${shown.late}`),
});
