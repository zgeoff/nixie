import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { accountIDOutput } from '../sends/account-id-output.ts';
import { eventID } from './shown-event.ts';

// What the assistant gets of an event that it made, changed, cancelled or answered.
export const changedOutput = z.object({
  accountID: accountIDOutput,
  eventID,
  link: field.outsideText().nullable(),
});

export type ChangedOutput = z.infer<typeof changedOutput>;
