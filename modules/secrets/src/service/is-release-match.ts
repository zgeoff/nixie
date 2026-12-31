import { isDeepStrictEqual } from 'node:util';
import { isBoundSite } from '../binding/is-bound-site.ts';
import { listBindings } from '../binding/list-bindings.ts';
import type { Binding, Placement, Sites } from '../types.ts';

// Whether the release's sites reach the same hosts as the sites a secret was put with, and place it
// the same way there. Each binding needs a partner of its own, so no host moves to another placement.
export function isReleaseMatch(release: Sites, own: Sites): boolean {
  if ('approvedByAction' in release || 'approvedByAction' in own) {
    return false;
  }

  const unpaired = [...listBindings(release)];
  const kept = listBindings(own);

  if (unpaired.length !== kept.length || hasHostWithTwoPlacements(kept)) {
    return false;
  }

  return kept.every((binding) => {
    const at = unpaired.findIndex((candidate) => isPartner(candidate, binding));

    if (at === -1) {
      return false;
    }

    unpaired.splice(at, 1);

    return true;
  });
}

// A request goes by the first binding that allows it, so on a host with two placements a release that
// reorders the bindings or moves a path between them would move the secret to the other placement.
function hasHostWithTwoPlacements(bindings: readonly Binding[]): boolean {
  return bindings.some((one) =>
    bindings.some(
      (other) => !isDeepStrictEqual(one.placement, other.placement) && hasSharedHost(one, other),
    ),
  );
}

function hasSharedHost(one: Binding, other: Binding): boolean {
  const otherSuffixes = other.hostSuffixes ?? [];

  return (
    one.origins.some((origin) => isBoundSite(other, new URL(origin))) ||
    (one.hostSuffixes ?? []).some((suffix) =>
      otherSuffixes.some((entry) => entry.endsWith(suffix) || suffix.endsWith(entry)),
    )
  );
}

function isPartner(release: Binding, own: Binding): boolean {
  return (
    isSent(release.placement) &&
    isDeepStrictEqual(release.placement, own.placement) &&
    hasSameEntries(release.origins, own.origins) &&
    hasSameEntries(release.hostSuffixes ?? [], own.hostSuffixes ?? [])
  );
}

// Whether nixie sends the secret itself in a request, as a release may only change where that goes.
function isSent(placement: Placement): boolean {
  return placement.kind === 'header' || placement.kind === 'query' || placement.kind === 'basic';
}

function hasSameEntries(one: readonly string[], other: readonly string[]): boolean {
  return one.every((entry) => other.includes(entry)) && other.every((entry) => one.includes(entry));
}
