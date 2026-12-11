import type { ResultSources } from '../types';

// A result is outside text when it names a source and every one of its fields is untrusted. A
// result that mixes sources reaches the model as it is, and its tool marks its own outside fields.
// A result with no sources, such as a record of an earlier release, holds nothing from outside.
export function isOutsideSources(sources: ResultSources): boolean {
  const values = Object.values(sources);

  return values.length > 0 && values.every((source) => source === 'untrusted');
}
