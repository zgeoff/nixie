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
    `Your payment of ${shown.amount} at ${shown.shop} was cut off after it began, so it may have gone through. The Wallet page shows ${shown.purchase} as unconfirmed. Ask ${shown.ownerName} to look at the bank's app. Don't pay again before that.`,
});
