import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE } from '../constants.ts';

// What a list and a status line say of an account.
export const accountFacts = z.object({
  accountID: field.id(ACCOUNT_SUBJECT_TYPE),
  address: field.outsideText(),
  isOn: z.boolean(),
  state: z.enum(['working', 'failing', 'ended']),
  why: z.enum(['denied', 'refused', 'busy', 'no-answer']).nullable(),
  brokenSinceMs: field.time().nullable(),
  lastWorkedAtMs: field.time().nullable(),
  endsAtMs: field.time().nullable(),
});
