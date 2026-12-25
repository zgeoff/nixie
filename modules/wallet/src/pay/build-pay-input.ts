import { z } from 'zod';

interface PayInputTypes {
  // what the browser calls a view, and the vault a card, so that a short ID of one works here too
  readonly view: string;
  readonly entry: string;
}

export function buildPayInput(types: PayInputTypes) {
  return z.strictObject({
    viewID: z
      .string()
      .min(1)
      .max(200)
      .meta({ field: 'id', subjectType: types.view })
      .describe(
        'The ID of the view that shows the checkout, such as vue_3k9a, as reading the page gave it.',
      ),
    submit: z
      .string()
      .min(1)
      .max(200)
      .describe('The control that submits the payment, such as E12, as the view names it.'),
    amount: z
      .strictObject({
        value: z.string().min(1).max(40).describe('A decimal with no currency sign, such as 8.00.'),
        currency: z
          .string()
          .length(3)
          .describe("The ISO code of the page's currency in capitals, such as EUR."),
      })
      .describe("The amount that you expect the checkout to charge, in the page's own currency."),
    item: z
      .string()
      .min(1)
      .max(200)
      .describe('What you buy, in a few words, such as one font licence.'),
    entryID: z
      .string()
      .meta({ field: 'id', subjectType: types.entry })
      .exactOptional()
      .describe(
        'The ID of the card, such as acc_5c2w, as wallet_read lists it. Needed when the vault holds more than one card.',
      ),
    repeats: z
      .enum(['monthly', 'yearly'])
      .exactOptional()
      .describe('Set it when the purchase is a subscription that charges again.'),
  });
}

export type PayInput = z.infer<ReturnType<typeof buildPayInput>>;
