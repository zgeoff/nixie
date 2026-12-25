import type { Listing } from '@heynixie/kernel';
import { hasTriggerField } from '../../words/schema/has-trigger-field.ts';
import type { StartsLoaded } from '../types.ts';

// Whether every surface shows the operation from the start. One that takes a trigger never is, because
// its form changes as triggers come and go.
export function isStartingLoaded(startsLoaded: StartsLoaded, listing: Listing): boolean {
  return startsLoaded === 'all'
    ? !hasTriggerField(listing.input)
    : startsLoaded.includes(listing.operation);
}
