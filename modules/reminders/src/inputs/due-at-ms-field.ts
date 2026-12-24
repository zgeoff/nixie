import { field } from '@heynixie/kernel';

// Takes any whole number, so set and reschedule can refuse a time before now as in-the-past.
export const dueAtMsField = field
  .time()
  .describe('When the reminder comes, which must be later than now.');

export const newDueAtMsField = field.time().describe('The new time, which must be later than now.');
