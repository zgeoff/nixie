import type { MessageSource } from '../types.ts';

// The code runs a forgotten message came from, which the owner may forget as well.
export function pickCodeRuns(sources: readonly MessageSource[]): string[] {
  return sources
    .filter((source) => source.sender === 'code' && source.type === 'code-run')
    .map((source) => source.id);
}
