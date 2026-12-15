import type { BodyFieldReader } from '@heynixie/api';
import type { FeatureID } from '@heynixie/contract';
import type { ToolGroup } from '@heynixie/tools/groups';
import type { TextSource, WakeMailSource } from '@heynixie/triggers/wake';

export interface FeatureProvider {
  readonly toolGroup?: ToolGroup;
  readonly buildBodyFieldReader?: (replyExpiryMs: number) => BodyFieldReader;
  readonly textSource?: TextSource;
  readonly mailSource?: WakeMailSource;
}

type Providers<IDs extends FeatureID> = Readonly<
  Record<IDs | 'always', FeatureProvider> & Partial<Record<FeatureID, FeatureProvider>>
>;

export type ServerProviders = Providers<
  'voice' | 'google' | 'devices' | 'vault' | 'wallet' | 'mail' | 'phone'
>;
