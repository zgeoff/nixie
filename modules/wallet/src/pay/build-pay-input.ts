import { z } from 'zod';
import { cardControls } from './card-controls.ts';
import { parseShopHost } from './parse-shop-host.ts';

interface PayInputTypes {
  // what the browser calls a view, and the vault a card, so that a short ID of one works here too
  readonly view: string;
  readonly entry: string;
}

const submit = z
  .string()
  .min(1)
  .max(200)
  .describe('The control that submits the payment, such as E12, as the view names it.');

const amount = z
  .strictObject({
    value: z.string().min(1).max(40).describe('A decimal with no currency sign, such as 8.00.'),
    currency: z
      .string()
      .length(3)
      .describe(
        "The ISO code of the shop's currency in capitals, such as EUR. When the page shows only $, say which dollar the shop charges in, such as CAD.",
      ),
  })
  .describe("The amount that you expect the checkout to charge, in the page's own currency.");

const item = z
  .string()
  .min(1)
  .max(200)
  .describe('What you buy, in a few words, such as one font licence.');

const repeats = z
  .enum(['monthly', 'yearly'])
  .exactOptional()
  .describe('Set it when the purchase is a subscription that charges again.');

const viewText = z.string().min(1).max(200);
const entryText = z.string();

const shop = z
  .string()
  .min(1)
  .max(200)
  .refine((address) => parseShopHost(address) !== null, 'Give the shop’s web address.')
  .exactOptional()
  .describe(
    'The shop’s own site, such as reef.example, when you pay on a payment company’s page. Use the shop name that wallet_read shows for past purchases. Leave it out when you pay on the shop’s own page.',
  );

export function buildPayInput(types: PayInputTypes) {
  return z.strictObject({
    viewID: viewText.meta({
      field: 'id',
      subjectType: types.view,
      description:
        'The ID of the view that shows the checkout, such as vue_3k9a, as reading the page gave it.',
    }),
    submit,
    amount,
    item,
    shop,
    card: cardControls
      .exactOptional()
      .describe(
        'The card controls as vault_inspect with kind card names them, such as {"number":"E3","expiryMonth":"E4","expiryYear":"E5","code":"E6"}. Leave it out when the page marks one field for each part.',
      ),
    entryID: entryText
      .meta({
        field: 'id',
        subjectType: types.entry,
        description:
          'The ID of the card, such as acc_5c2w, as wallet_read lists it. Needed when the vault holds more than one card.',
      })
      .exactOptional(),
    repeats,
  });
}

export type PayInput = z.infer<ReturnType<typeof buildPayInput>>;
