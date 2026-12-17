import { meaning } from '@heynixie/kernel';

// Takes any whole number, so set and reschedule can refuse a time before now as in-the-past.
export const dueAtMsField = meaning.time().describe('When the reminder comes.');
export const newDueAtMsField = meaning.time().describe('The new time.');
