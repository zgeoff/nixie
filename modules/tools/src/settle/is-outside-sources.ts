import type { ResultSources } from '../types';

// A result is outside text when every one of its fields is untrusted. A result that mixes sources
// reaches the model as it is, and its tool marks its own outside fields.
export function isOutsideSources(sources: ResultSources): boolean {
  return Object.values(sources).every((source) => source === 'untrusted');
}
