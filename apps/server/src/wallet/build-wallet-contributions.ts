import { readWalletBodyFields, walletToolGroup } from '@heynixie/wallet';
import { toolGroup } from '../conversation/tool-group';
import { bodyFieldReader } from '../server/body-field-reader';

export function buildWalletContributions() {
  return [toolGroup.provide(walletToolGroup), bodyFieldReader.provide(readWalletBodyFields)];
}
