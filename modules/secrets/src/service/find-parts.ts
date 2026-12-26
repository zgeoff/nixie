import { findTypedPlacement } from '../parts/find-typed-placement.ts';
import type { SecretParts, Sites } from '../types.ts';
import type { SitesRead } from './own-sites.ts';
import { pickSites } from './pick-sites.ts';

// The parts that the scrub looks for in a kept value, or undefined for one with none. Once the sites
// are lost, nobody can say whether it had parts, so it counts as a value whose parts have no names.
export function findParts(
  own: SitesRead | undefined,
  fallback: Sites | undefined,
): SecretParts | undefined {
  return own?.kind === 'lost' ? {} : findTypedPlacement(pickSites(own, fallback))?.parts;
}
