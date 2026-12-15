import type { ToolGroup } from '@heynixie/tools/groups';
import type { FeatureProvider } from './types';

export function buildToolGroups(providers: readonly FeatureProvider[]): readonly ToolGroup[] {
  return providers.flatMap((provider) => provider.toolGroup ?? []);
}
