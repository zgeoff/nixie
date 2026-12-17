import { isRecord } from '@zgeoff/std';
import type { TagRule } from './types.ts';

// The tags of the root turbo.json, in its order, each with the tags it may depend on.
export function pickTagRules(turbo: unknown): TagRule[] {
  const boundaries = isRecord(turbo) ? turbo['boundaries'] : undefined;
  const tags = isRecord(boundaries) ? boundaries['tags'] : undefined;

  if (!isRecord(tags)) {
    return [];
  }

  return Object.entries(tags).map(([tag, rule]) => ({ tag, allow: pickAllow(rule) }));
}

function pickAllow(rule: unknown): string[] {
  const dependencies = isRecord(rule) ? rule['dependencies'] : undefined;
  const allow = isRecord(dependencies) ? dependencies['allow'] : undefined;

  return Array.isArray(allow) ? allow.map(String) : [];
}
