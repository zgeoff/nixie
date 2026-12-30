import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { buildPayInput } from './pay/build-pay-input.ts';
import { buildPay } from './pay/build-pay.ts';
import { readRefsToOpen } from './pay/read-refs-to-open.ts';
import { unconfirmedMessage } from './pay/unconfirmed-message.ts';
import { buildCancel } from './purchase/build-cancel.ts';
import { buildForgetPurchase } from './purchase/build-forget-purchase.ts';
import { buildMarkNotCharged } from './purchase/build-mark-not-charged.ts';
import { buildMarkPaid } from './purchase/build-mark-paid.ts';
import { buildRatesWorker } from './rates/build-rates-worker.ts';
import { buildReadWallet } from './read/build-read-wallet.ts';
import { WALLET_MIGRATIONS } from './schema/wallet-migrations.ts';
import { ITEMS_PROJECTION } from './state/items-projection.ts';
import { PURCHASES_PROJECTION } from './state/purchases-projection.ts';
import { RATES_PROJECTION } from './state/rates-projection.ts';
import type { CheckoutView, WalletOptions, WalletTables } from './types.ts';

// Pays with your cards, and remembers what nixie bought. Each call builds its own kit, so every host
// installs a fresh wallet.
export function createWallet<View extends CheckoutView>(options: WalletOptions<View>) {
  const kit = defineFeature<WalletTables>()({
    name: 'wallet',
    subjects: {
      // the amounts, which a forget leaves
      purchase: { shortIDPrefix: 'pur', forget: 'never' },

      // what you bought
      item: { shortIDPrefix: 'itm', forget: 'plain' },
      rates: { shortIDPrefix: 'rts', forget: 'never' },
    },
    migrations: WALLET_MIGRATIONS,
    uses: {
      files: files.use(),
      messages: threads.messages.use({ unconfirmed: unconfirmedMessage }),
    },
  });

  const payInput = buildPayInput({
    view: options.checkout.viewType,
    entry: options.cards.entryType,
  });

  const feature = kit.feature({
    about: 'pay at a checkout, review purchases and correct payment records.',
    operations: {
      'wallet.pay': buildPay(kit, {
        input: payInput,
        cards: options.cards,
        checkout: options.checkout,
        conversionMargin: options.conversionMargin,
        ownerName: options.ownerName,
        files: kit.uses.files,
        deliver: kit.uses.messages.deliver,
      }),
      'wallet.read': buildReadWallet(kit, options),
      'wallet.cancel': buildCancel(kit),
      'wallet.mark-not-charged': buildMarkNotCharged(kit),
      'wallet.mark-paid': buildMarkPaid(kit),
      'wallet.forget': buildForgetPurchase(kit),
    },
    projections: [
      kit.projection(PURCHASES_PROJECTION),
      kit.projection(ITEMS_PROJECTION),
      kit.projection(RATES_PROJECTION),
    ],
    workers: options.rates === null ? [] : [kit.worker(buildRatesWorker(options.rates))],
  });

  return {
    feature,

    // The secrets that a payment may open, for what keeps the cards.
    readRefsToOpen: kit.readPort((tx, input: unknown) => {
      const parsed = payInput.safeParse(input);

      return parsed.success ? readRefsToOpen(tx, options.cards, parsed.data) : Promise.resolve([]);
    }),
  };
}
