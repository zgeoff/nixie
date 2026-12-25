import type { FeatureNetwork, SealedSecret } from '@heynixie/kernel';

// The network and the key of the work that asks. The network adds the key's secret on the way out.
export interface Outside {
  readonly network: Pick<FeatureNetwork, 'fetch'>;
  readonly signal: AbortSignal;
  readonly secret: SealedSecret;
  readonly accountID: string;
}
