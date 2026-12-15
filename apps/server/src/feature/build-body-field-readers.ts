import type { BodyFieldReader } from '@heynixie/api';
import type { FeatureProvider } from './types';

export function buildBodyFieldReaders(
  providers: readonly FeatureProvider[],
  replyExpiryMs: number,
): readonly BodyFieldReader[] {
  return providers.flatMap((provider) => provider.buildBodyFieldReader?.(replyExpiryMs) ?? []);
}
