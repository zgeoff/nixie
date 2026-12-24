import type { CheckedAttempt } from '@heynixie/kernel';
import { listBindings } from '../binding/list-bindings.ts';
import { findCardPart } from '../service/find-card-part.ts';
import type { Sites } from '../types.ts';
import type { FoundPage } from './types.ts';

export interface FillTarget {
  readonly control: string;
  readonly sites: Sites;
}

// origins: the only sites that the page may send the value to
export type FillPlace =
  | { readonly kind: 'allowed'; readonly origins: readonly string[] }
  | {
      readonly kind: 'stopped';
      readonly at: { readonly kind: 'control' | 'site'; readonly control: string };
    };

// Whether the secret may be typed into the control where the browser found it. A password goes where
// one of its bindings names both the page and the frame. A card goes where the approved action does,
// and one with bindings of its own needs those too.
export function pickFillPlace(
  target: FillTarget,
  page: Pick<FoundPage, 'controls' | 'origin'>,
  destinations: CheckedAttempt['destinations'],
): FillPlace {
  const [found, ...others] = page.controls.filter((entry) => entry.control === target.control);

  if (found === undefined || others.length > 0) {
    return { kind: 'stopped', at: { kind: 'control', control: target.control } };
  }

  const top = parseSecureOrigin(page.origin);
  const frame = parseSecureOrigin(found.origin);
  const stopped = { kind: 'stopped', at: { kind: 'site', control: target.control } } as const;

  // A control in the top page is at the page's own address.
  if (top === null || frame === null || (found.depth === 0 && frame !== top)) {
    return stopped;
  }

  const spot = { top, frame, depth: found.depth };
  const isCard = findCardPart(target.sites) !== undefined;
  const approved = isCard ? findApprovedOrigins(destinations, spot) : null;
  const bound = 'approvedByAction' in target.sites ? null : findBoundOrigins(target.sites, spot);

  // Each rule that the secret is under has to allow the place.
  if ((isCard && approved === null) || (!('approvedByAction' in target.sites) && bound === null)) {
    return stopped;
  }

  const allowed = approved ?? bound ?? [];

  return {
    kind: 'allowed',
    origins: bound === null ? allowed : allowed.filter((origin) => bound.includes(origin)),
  };
}

function parseSecureOrigin(address: string): string | null {
  const url = URL.parse(address);

  return url?.protocol === 'https:' ? url.origin : null;
}

interface Spot {
  readonly top: string;
  readonly frame: string;
  readonly depth: number;
}

// How deep a card's control may sit: in the top page, or in a frame directly in it.
const DEEPEST_CARD_FRAME = 1;

// The shop is the action's one host, on any port, and each payment frame is named by its origin.
function findApprovedOrigins(
  destinations: CheckedAttempt['destinations'],
  spot: Spot,
): readonly string[] | null {
  const [shop, ...others] = destinations.filter((place) => place.kind === 'host');

  if (
    shop === undefined ||
    others.length > 0 ||
    parseShopHostname(shop.id) !== new URL(spot.top).hostname
  ) {
    return null;
  }

  const frames = destinations.flatMap((place) =>
    place.kind === 'payment-frame' ? (parseSecureOrigin(place.id) ?? []) : [],
  );

  const isAllowed =
    spot.depth === 0 || (spot.depth === DEEPEST_CARD_FRAME && frames.includes(spot.frame));

  return isAllowed ? [spot.top, ...frames] : null;
}

// null for a text that names more than a host, such as a user name or a path, which reads as another
// shop on a card than the one it stands for.
function parseShopHostname(id: string): string | null {
  const url = URL.parse(`https://${id}`);

  return url !== null && url.href === `${url.origin}/` ? url.hostname : null;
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
