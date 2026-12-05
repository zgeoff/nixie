import type { VaultService } from '../vault-service';

interface WalletOffError {
  readonly data: { readonly feature: 'wallet' };
}

type BuildFeatureOff = (error: WalletOffError) => Error;

// A card entry stays in the vault while the wallet is off, and the vault refuses every call on it
// but a list until the wallet is on again. The refusal throws the call's FEATURE_OFF for the wallet.
export function makeCardOffRefusal(
  service: Pick<VaultService, 'readEntryFacts' | 'isCardsOn'>,
): (account: string, buildFeatureOff: BuildFeatureOff) => Promise<void> {
  return async (account, buildFeatureOff) => {
    const entry = await service.readEntryFacts(account);

    if (entry?.kind === 'card' && !service.isCardsOn()) {
      throw buildFeatureOff({ data: { feature: 'wallet' } });
    }
  };
}
