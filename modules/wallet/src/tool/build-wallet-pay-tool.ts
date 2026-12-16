import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { preparePayCall } from '../pay/prepare-pay-call';
import { refusePay } from '../pay/refuse-pay';
import type { PayToolOptions } from '../pay/types';
import { walletDeclarations } from './wallet-declarations';
import { walletToolNames } from './wallet-tool-names';

const inputSchema = z.strictObject({
  tab: z.string().min(1).describe('The ID of an open tab that shows the checkout, such as t1.'),
  amount: z
    .strictObject({
      value: z.string().min(1).describe('A decimal string with no currency sign, such as 8.00.'),
      currency: z
        .string()
        .min(3)
        .max(3)
        .describe('The ISO code of the page’s currency in capitals, such as EUR.'),
    })
    .describe('The amount you expect the checkout to charge, in the page’s own currency.'),
  item: z
    .string()
    .min(1)
    .max(200)
    .describe('What you buy, in a few words, such as one font licence.'),
  card: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'The ID of the card, as wallet.read lists it, such as c3w8p1z6mt. Needed when the ' +
        'vault holds more than one card.',
    ),
  submit: z
    .string()
    .min(1)
    .describe(
      'The ID of the control that submits the payment, as computer.browser_read in ' +
        'snapshot mode marks it, such as E12.',
    ),
  repeats: z
    .enum(['monthly', 'yearly'])
    .exactOptional()
    .describe('Set it when the purchase is a subscription that charges again.'),
});

// wallet.pay: fills one of the vault's cards into the checkout that a tab shows, and submits it. The
// call is queued: it runs when a rule allows it, and asks {{ owner.name }} when none does.
export function buildWalletPayTool(options: PayToolOptions): ToolDefinition {
  return defineTool({
    name: walletToolNames.pay,
    description:
      'Pays for what an open tab shows with one of your cards. You never see the card: nixie ' +
      'types its number, expiry and code into the checkout’s card fields and presses the submit ' +
      'control in one step, only while the total on the page is the one you declared. Use it on ' +
      'a checkout page, after you read the page in snapshot mode for its total and its submit ' +
      'control. Declare the amount you expect to pay as a decimal in the page’s own currency, ' +
      'and what you buy in item. A subscription sets repeats. status paid means the page holds ' +
      'no card field and no bank check after the submit. When the submit may have gone out and ' +
      'nixie cannot tell whether the payment passed, status is unconfirmed, and its note says ' +
      'where the fill stopped: tell {{ owner.name }} to check the bank’s app. Another payment ' +
      'of the same amount to the same site waits for {{ owner.name }}’s approval until they ' +
      'mark the first as never charged on the wallet page. Refused: ' +
      'WHICH_CARD when the vault holds several cards and you name none, TOTAL_MISMATCH when the ' +
      'page shows another total than you declared, NO_CARD_FIELD when the page holds no card ' +
      'field it may fill, and TOTAL_CHANGED when the total moved before the submit, with nothing ' +
      'submitted. wallet.read lists your cards, and wallet.cancel marks a subscription ' +
      'cancelled once you cancelled it on the site.',
    input: inputSchema,
    output: z.strictObject({
      status: z.enum(['paid', 'unconfirmed']).exactOptional(),
      purchase: z.string().exactOptional(),
      merchant: z.string().exactOptional(),
      pageTotal: z.string().exactOptional(),
      charged: z.string().exactOptional(),
      note: z.string().exactOptional(),
      tab: z.string().exactOptional(),
      url: z.string().exactOptional(),
      text: z.string().exactOptional(),
      refused: z.looseObject({}).exactOptional(),
    }),
    declaration: walletDeclarations.pay,
    execution: 'queued',
    prepare: (input, context) => preparePayCall(options, { input, run: context.run }),
    run: () =>
      Promise.resolve({
        status: 'ok',
        ...refusePay('QUEUED_ONLY', 'wallet.pay runs only queued'),
      }),
  });
}
