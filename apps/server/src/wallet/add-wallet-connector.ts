import { walletToolNames } from '@heynixie/wallet';
import type { ActionConnectors } from '../types';
import type { WalletPart } from './start-wallet-part';

// wallet.pay needs the computer and the vault, so the part adds its connector after the queue is
// built. Without a wallet, the actions gain nothing.
export function addWalletConnector<Actions extends ActionConnectors>(
  actions: Actions,
  wallet: WalletPart | null | undefined,
): Actions {
  if (wallet === null || wallet === undefined || wallet.connector === null) {
    return actions;
  }

  return {
    ...actions,
    connectors: new Map([...actions.connectors, [walletToolNames.pay, wallet.connector]]),
  };
}
