import { threads } from '@heynixie/threads';
import { z } from 'zod';

// A payment ended with no answer that a result could carry. ownerName is what the assistant calls you.
export const unconfirmedMessage = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'wallet',
  value: z.object({
    // the purchase's short ID
    purchase: z.string(),
    amount: z.string(),
    shop: z.string(),
    ownerName: z.string(),
  }),
  formatWords: (shown) =>
    `Your payment of ${shown.amount} at ${shown.shop} was cut off after it began, so it may have gone through. The Wallet page shows ${shown.purchase} as unconfirmed. Before paying again, check the page, a receipt or the shop’s order list. Use wallet_mark_paid if it went through or wallet_mark_not_charged if you confirm that it did not. If you still cannot tell, ask ${shown.ownerName} to look at the bank's app.`,
});
