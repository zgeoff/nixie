import type { Listing } from '@heynixie/kernel';
import { hasTriggerField } from '../schema/has-trigger-field.ts';
import type { ToolSurfaceOptions } from '../types.ts';

// Whether a list that holds only some of the tools holds this one from the start. A tool with a
// trigger field never starts loaded, because its form changes as triggers come and go.
export function isStartingLoaded(
  startsLoaded: ToolSurfaceOptions['startsLoaded'],
  listing: Pick<Listing, 'operation' | 'input'>,
): boolean {
  return startsLoaded === 'all'
    ? !hasTriggerField(listing.input)
    : startsLoaded.includes(listing.operation);
}
