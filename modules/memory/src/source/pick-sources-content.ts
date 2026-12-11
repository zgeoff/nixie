import type { ContentSource } from '@heynixie/log/records';
import type { RuleSource } from '@heynixie/policy/rules';
import type { MemorySource } from '../types';

// A text reads as the user's only when every cited event is the user's own message and the step
// that wrote it had read nothing but the user's content. Anything else, or no citation, leaves it
// outside content.
export function pickSourcesContent(
  sources: readonly MemorySource[],
  stepSources: readonly RuleSource[],
): ContentSource {
  return sources.length > 0 &&
    sources.every((source) => source.kind === 'owner_message') &&
    stepSources.every((source) => source === 'owner')
    ? 'owner'
    : 'untrusted';
}
