import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { HOME_CURRENCY } from '../constants.ts';
import { formatAmount } from '../money/format-amount.ts';
import type { PayIntent } from './pay-intent.ts';
import type { PayAttempt } from './run-pay-attempt.ts';

const paid = {
  purchaseID: z.string().meta({ field: 'id', subjectType: 'wallet.purchase' }),

  // in dollars, or left out when nixie knew no rate
  charged: z.string().exactOptional(),
  page: z.object({ text: field.outsideText() }).exactOptional(),
};

export const payOutput = z.discriminatedUnion('status', [
  z.object({ status: z.literal('paid'), ...paid }),
  z.object({ status: z.literal('unconfirmed'), ...paid, reason: z.string() }),
]);

export type PayOutput = z.infer<typeof payOutput>;

export function buildPayOutput(
  intent: Pick<PayIntent, 'chargedMicros' | 'purchaseID'>,
  sent: Exclude<PayAttempt, { readonly kind: 'unsent' }>,
  ownerName: string,
): PayOutput {
  const shown = {
    purchaseID: intent.purchaseID,
    ...(intent.chargedMicros === null
      ? {}
      : { charged: formatAmount(intent.chargedMicros, HOME_CURRENCY) }),
    ...(sent.text === null ? {} : { page: { text: sent.text } }),
  };

  return sent.kind === 'paid'
    ? { status: 'paid', ...shown }
    : {
        status: 'unconfirmed',
        ...shown,
        reason: `${sent.reason}. The Wallet page shows the purchase as unconfirmed. Check the page, a receipt or the shop’s order list. Use wallet_mark_paid if it went through or wallet_mark_not_charged if you confirm that it did not. If you still cannot tell, ask ${ownerName} to look at the bank's app. Another payment of the same amount to this shop asks ${ownerName} first while this one is unconfirmed.`,
      };
}
