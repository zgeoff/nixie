import { walletPurchasesProjection } from '@heynixie/wallet';
import { buildFeature } from '../feature/build-feature';
import { startWalletPart } from './start-wallet-part';

export const walletFeature = buildFeature(
  {
    id: 'wallet',
    history: { projections: [walletPurchasesProjection] },
    start: startWalletPart,
  },
  {
    name: 'wallet',
    requires: ['vault', 'computer'],
    needs: ['inputs', 'context', 'vault', 'computer'],
    buildDependencies: (get) => {
      const options = get('inputs').options;

      return [
        {
          vault: get('vault').service,
          computer: get('computer'),
          cleanup: options.cleanup,
          conversionMargin: options.config.wallet?.conversion_margin ?? 0,
          ratesURL: options.config.display?.rates_url ?? null,
        },
        get('context').apiContext,
      ];
    },
  },
);
