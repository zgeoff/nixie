import type { FeatureProcedures } from '@heynixie/api';
import type { WalletProcedureInputs } from './create-wallet-procedures';
import { createWalletProcedures } from './create-wallet-procedures';

// What the wallet adds to the API when it is on: its procedures, over the wallet's own records.
export function buildWalletFeatureProcedures(
  inputs: WalletProcedureInputs,
): Pick<FeatureProcedures, 'wallet'> {
  return { wallet: (api) => createWalletProcedures(api, inputs) };
}
