import type { SourceRef } from '../../system/modules/types.ts';

// The code runs a forgotten message came from, which the owner may forget as well.
export function pickCodeRuns(sources: readonly SourceRef[]): string[] {
  return sources
    .filter((source) => source.sender === 'code' && source.type === 'code.run')
    .map((source) => source.id);
}
