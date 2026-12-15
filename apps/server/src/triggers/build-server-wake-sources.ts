import { buildWakeSources } from '@heynixie/triggers/wake';
import type { WakeSources } from '@heynixie/triggers/wake';
import type { FeatureProvider } from '../feature/types';

export function buildServerWakeSources(providers: readonly FeatureProvider[]): WakeSources {
  return buildWakeSources(
    providers.flatMap((provider) => provider.mailSource ?? []),
    providers.flatMap((provider) => provider.textSource ?? []),
  );
}
