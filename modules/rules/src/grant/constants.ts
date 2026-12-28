import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const GRANT_OPERATION = 'rules.grant';

// The stored name says task, and the event holds a subject of any type.
export const TASK_RULE_WRITTEN_KIND = 'rules.task-rule-written';

// A subject's rules are due to be asked for until their card is open.
export const GRANT_OFFERED_KIND = 'rules.grant-offered';
export const GRANT_OFFER_CLOSED_KIND = 'rules.grant-offer-closed';

// The kinds of place whose spellings the rules bring into one form.
export const PLACE_KINDS = ['address', 'host', 'origin', 'payment-frame'];

export const restoredGrantSchema = z.object({
  operations: z.array(z.string()),
  places: z.array(z.string()),
});

export const grantInputSchema = z.strictObject({
  restored: restoredGrantSchema.optional(),
  subject: field
    .subject()
    .describe(
      'The ID of the work the rules are for, such as tsk_4k2p, as the result that created or listed it gives it.',
    ),
});

export const grantOutputSchema = z.object({
  // the short ID of each rule the card added or changed
  rules: z.array(z.string()),
});

export const grantRefusalSchema = z.object({
  code: z.enum(['missing', 'nothing_to_change']),
  message: z.string(),
});

export const takeBackGrantInputSchema = z.strictObject({
  grantActionID: field
    .id('kernel.action')
    .describe("The approved card's action, which wrote the rules."),
});

export const takeBackGrantOutputSchema = z.object({
  // the short ID of each rule it retired, or took the card's exception out of
  takenBack: z.array(z.string()),

  // the rules that hold what the card wrote and stay, because they changed since or can't be read
  left: z.array(z.string()),
});
