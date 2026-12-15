import type { FakeBrowser } from '@heynixie/browser';
import type { Checkout } from '@heynixie/purchasing';

export function viaBrowser(web: Pick<FakeBrowser, 'acceptedKinds' | 'submit'>): Checkout {
  return {
    accepts: async (merchant) => {
      await Promise.resolve();

      return web.acceptedKinds(merchant);
    },
    pay: async (order) => {
      await Promise.resolve();

      const receipt = web.submit({
        key: order.key,
        host: order.merchant,
        item: order.item,
        amount: order.amount,
        methodKind: order.method.kind,
      });

      return { confirmation: receipt.confirmation };
    },
  };
}
