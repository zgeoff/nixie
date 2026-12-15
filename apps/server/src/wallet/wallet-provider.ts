import { readWalletBodyFields, walletToolGroup } from '@heynixie/wallet';
import type { FeatureProvider } from '../feature/types';

export const walletProvider: FeatureProvider = {
  toolGroup: walletToolGroup,
  buildBodyFieldReader: () => readWalletBodyFields,
};
