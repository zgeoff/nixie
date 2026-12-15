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

type ProviderID = 'voice' | 'google' | 'devices' | 'always' | 'vault' | 'wallet' | 'mail' | 'phone';

export type ServerProviders = Readonly<
  Pick<Record<FeatureID | 'always', FeatureProvider>, ProviderID>
>;
