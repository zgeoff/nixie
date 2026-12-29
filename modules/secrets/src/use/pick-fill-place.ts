import type { CheckedAttempt } from '@heynixie/kernel';
import { listBindings } from '../binding/list-bindings.ts';
import { findTypedPlacement } from '../parts/find-typed-placement.ts';
import type { Sites } from '../types.ts';
import { parseSecureOrigin } from './parse-secure-origin.ts';
import type { FoundPage } from './types.ts';

export interface FillTarget {
  readonly control: string;
  readonly sites: Sites;
}

interface TopPage extends Pick<FoundPage, 'controls'> {
  // the page's https origin, as its address was parsed
  readonly top: string;
  readonly submitPostsTo: string | null;
}

// origins: the only sites that the page may send the value to
export type FillPlace =
  | { readonly kind: 'allowed'; readonly origins: readonly string[] }
  | {
      readonly kind: 'stopped';
      readonly at: { readonly kind: 'control' | 'site'; readonly control: string };
    };

// Whether the secret may be typed into the control where the browser found it. A password goes where
// one of its bindings names both the page and the frame. A value with parts goes where the approved
// action does, and one with bindings of its own needs those too.
export function pickFillPlace(
  target: FillTarget,
  page: TopPage,
  destinations: CheckedAttempt['destinations'],
): FillPlace {
  const [found, ...others] = page.controls.filter((entry) => entry.control === target.control);

  if (found === undefined || others.length > 0) {
    return { kind: 'stopped', at: { kind: 'control', control: target.control } };
  }

  const top = page.top;
  const frame = parseSecureOrigin(found.origin);
  const stopped = { kind: 'stopped', at: { kind: 'site', control: target.control } } as const;

  // A control in the top page is at the page's own address.
  if (frame === null || (found.depth === 0 && frame !== top)) {
    return stopped;
  }

  const spot = { top, frame, depth: found.depth };
  const hasParts = findTypedPlacement(target.sites)?.parts !== undefined;
  const approved = hasParts ? findApprovedOrigins(destinations, spot) : null;
  const bound = 'approvedByAction' in target.sites ? null : findBoundOrigins(target.sites, spot);

  // Each rule that the secret is under has to allow the place.
  if (
    (hasParts && approved === null) ||
    (!('approvedByAction' in target.sites) && bound === null)
  ) {
    return stopped;
  }

  const allowed = approved ?? bound ?? [];
  const origins = bound === null ? allowed : allowed.filter((origin) => bound.includes(origin));

  if (page.submitPostsTo !== null && !origins.includes(page.submitPostsTo)) {
    return stopped;
  }

  return { kind: 'allowed', origins };
}

interface Spot {
  readonly top: string;
  readonly frame: string;
  readonly depth: number;
}

// How deep a control may sit that takes a part: in the top page, or in a frame directly in it.
const DEEPEST_PART_FRAME = 1;

// The shop is the action's one host, on any port, and each payment frame is named by its origin. Each is
// compared as the text that the rules judged and you were shown, so no other way to write one opens
// anything.
function findApprovedOrigins(
  destinations: CheckedAttempt['destinations'],
  spot: Spot,
): readonly string[] | null {
  const [shop, ...others] = destinations.filter((place) => place.kind === 'host');

  if (shop === undefined || others.length > 0 || shop.id !== new URL(spot.top).hostname) {
    return null;
  }

  const frames = destinations
    .filter((place) => place.kind === 'payment-frame' && parseSecureOrigin(place.id) === place.id)
    .map((place) => place.id);

  const isAllowed =
    spot.depth === 0 || (spot.depth === DEEPEST_PART_FRAME && frames.includes(spot.frame));

  return isAllowed ? [spot.top, ...frames] : null;
}

function findBoundOrigins(sites: Sites, spot: Spot): readonly string[] | null {
  const fitting = listBindings(sites).find(
    (binding) =>
      binding.placement.kind === 'typed' &&
      binding.origins.includes(spot.top) &&
      binding.origins.includes(spot.frame),
  );

  return fitting?.origins ?? null;
}
