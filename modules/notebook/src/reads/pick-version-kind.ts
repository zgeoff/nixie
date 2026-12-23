import { EDITED_KIND, WRITTEN_KIND } from '../constants.ts';
import type { VersionKind } from '../types.ts';

// The kind of the event that holds a version. The first version an item holds was written, and each
// later one was edited, imported notes included.
export function pickVersionKind(version: number, firstVersion: number): VersionKind {
  return version === firstVersion ? WRITTEN_KIND : EDITED_KIND;
}
