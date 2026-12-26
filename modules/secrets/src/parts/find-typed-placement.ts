import { listBindings } from '../binding/list-bindings.ts';
import type { Sites, TypedPlacement } from '../types.ts';

// How a secret with these sites is typed, or undefined for one that never is. Every binding of a list
// types it alike.
export function findTypedPlacement(sites: Sites | null): TypedPlacement | undefined {
  if (sites === null) {
    return undefined;
  }

  if ('approvedByAction' in sites) {
    return sites.placement;
  }

  const placement = listBindings(sites)[0]?.placement;

  return placement?.kind === 'typed' ? placement : undefined;
}
