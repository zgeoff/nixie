import { z } from 'zod';

// the input of wallet.pay, as the model sends it
export const payArguments = z.strictObject({
  tab: z.string().min(1),
  amount: z.strictObject({ value: z.string().min(1), currency: z.string().length(3) }),
  item: z.string().min(1).max(200),
  card: z.string().min(1).optional(),
  submit: z.string().min(1),
  repeats: z.enum(['monthly', 'yearly']).optional(),
});

export type PayArguments = z.output<typeof payArguments>;
