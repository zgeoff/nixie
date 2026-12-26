import { findTypedPlacement } from '../parts/find-typed-placement.ts';
import type { Sites, ValueShape } from '../types.ts';
import type { SitesRead } from './own-sites.ts';
import { pickSites } from './pick-sites.ts';

// The noun and the parts that the scrub knows a kept value by, or undefined for one that no page takes.
// Once the sites are lost, nobody can say whether it had parts, so it counts as a value whose parts
// have no names.
export function findValueShape(
  own: SitesRead | undefined,
  fallback: Sites | undefined,
): ValueShape | undefined {
  return own?.kind === 'lost' ? { parts: {} } : findTypedPlacement(pickSites(own, fallback));
}
