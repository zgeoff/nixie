import type { ToolDefinition } from '@heynixie/tools/definition';
import type { FeatureTools } from '../types';

export function collectFeatureTools(features: readonly FeatureTools[]) {
  const groups: Record<FeatureTools['group'], ToolDefinition[]> = {
    computer: [],
    communications: [],
    definitions: [],
  };

  const conversationOnly: ToolDefinition[] = [];

  for (const feature of features) {
    conversationOnly.push(...(feature.conversationOnly ?? []));
    groups[feature.group].push(...(feature.conversationOnly ?? []), ...feature.availableToTasks);
  }

  return { ...groups, conversationOnly };
}
