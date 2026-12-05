import { z } from 'zod';

// What a card entry seals as its secret, which the vault seals as it seals a password
export const cardSecretSchema = z.object({
  number: z.string(),
  expiry: z.string(),
  code: z.string(),
});

export type CardSecret = z.output<typeof cardSecretSchema>;
