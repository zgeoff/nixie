import { z } from 'zod';

// What a password or a card field is for. new-password takes its repeat too.
export const fieldRole = z.enum([
  'username',
  'password',
  'new-password',
  'one-time-code',
  'card-number',
  'card-expiry',
  'card-expiry-month',
  'card-expiry-year',
  'card-code',
  'card-name',
]);

export type FieldRole = z.infer<typeof fieldRole>;
