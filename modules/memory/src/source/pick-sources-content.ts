import type { ContentSource } from '@heynixie/log/records';
import type { MemorySource } from '../types';

// A text that rests only on the user's own messages reads as the user's. Any other cited event, or
// none, leaves the text outside content.
export function pickSourcesContent(sources: readonly MemorySource[]): ContentSource {
  return sources.length > 0 && sources.every((source) => source.kind === 'owner_message')
    ? 'owner'
    : 'untrusted';
}
