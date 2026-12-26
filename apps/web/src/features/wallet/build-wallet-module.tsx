import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { describePaymentForget } from './describe-payment-forget.ts';
import type { WalletModuleOptions } from './types.ts';
import { WalletPage } from './wallet-page.tsx';

// The page of what nixie spent with your cards.
export function buildWalletModule(options: WalletModuleOptions): WebModule<'wallet'> {
  return {
    name: 'wallet',
    nav: [{ label: 'Wallet', to: '/wallet' }],
    needs: ['wallet.read'],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/wallet',
        component: () => <WalletPage cardsPage={options.cardsPage} linkPayer={options.linkPayer} />,
      }),
    ],
    watches: [
      { eventKindPrefix: 'wallet.', operations: ['wallet.read'] },

      // a forget erases what you bought, and writes no event of the wallet
      { eventKindPrefix: 'events.erased', operations: ['wallet.read'] },
    ],
    describeForget: describePaymentForget,
    erasingOperations: ['wallet.forget'],
  };
}
