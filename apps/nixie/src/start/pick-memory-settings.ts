import type { NixieEnvSettings } from '../types.ts';
import type { NixieMemorySettings } from './types.ts';

// The memory settings that the deployment made, or null when it made none. memory gives each other
// one its default.
export function pickMemorySettings(settings: NixieEnvSettings): NixieMemorySettings | null {
  const pinnedCoreTokens = settings.NIXIE_MEMORY_PINNED_CORE_TOKENS;

  const index = pickSet({
    tokens: settings.NIXIE_MEMORY_INDEX_TOKENS,
    openTopicItems: settings.NIXIE_MEMORY_INDEX_OPEN_TOPIC_ITEMS,
    topicPage: settings.NIXIE_MEMORY_INDEX_TOPIC_PAGE,
  });

  const triggers = pickSet({
    items: settings.NIXIE_MEMORY_TRIGGER_ITEMS,
    minScore: settings.NIXIE_MEMORY_TRIGGER_MIN_SCORE,
    minSimilarity: settings.NIXIE_MEMORY_TRIGGER_MIN_SIMILARITY,
  });

  const picked = {
    ...(pinnedCoreTokens === undefined ? {} : { pinnedCoreTokens }),
    ...(index === null ? {} : { index }),
    ...(triggers === null ? {} : { triggers }),
  };

  return Object.keys(picked).length === 0 ? null : picked;
}

function pickSet<K extends string>(
  values: Readonly<Record<K, number | undefined>>,
): Partial<Record<K, number>> | null {
  const picked: Partial<Record<K, number>> = {};

  for (const key in values) {
    if (Object.hasOwn(values, key)) {
      const value = values[key];

      if (value !== undefined) {
        picked[key] = value;
      }
    }
  }

  return Object.keys(picked).length === 0 ? null : picked;
}
