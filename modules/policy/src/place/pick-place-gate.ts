import { planPlacesNarrow } from './plan-places-narrow';
import { rankTrust } from './rank-trust';
import type { PlaceEntry, PlaceKey, Trust } from './types';

export type PlaceWrite =
  | { readonly kind: 'add'; readonly key: PlaceKey; readonly trust: Trust }
  | { readonly kind: 'change'; readonly placeID: string; readonly trust: Trust | undefined }
  | { readonly kind: 'remove'; readonly placeID: string };

export type PlaceGate =
  | { readonly status: 'open' }
  | { readonly status: 'passkey' }
  | {
      readonly status: 'refused';
      readonly reason: 'not_found' | 'self_entry' | 'raises_destination';
    };

// Decides what a change from the places page needs. A raise to act, an unblock and a key that covers
// subdomains take the passkey check. A block, a lower level and a name never do, and a lower level
// or a removal that leaves a destination higher through another entry is refused.
export function pickPlaceGate(entries: readonly PlaceEntry[], write: PlaceWrite): PlaceGate {
  if (write.kind === 'add') {
    return pickAddGate(write);
  }

  const target = entries.find((entry) => entry.placeID === write.placeID);

  if (target === undefined) {
    return { status: 'refused', reason: 'not_found' };
  }

  if (target.trust === 'self') {
    return { status: 'refused', reason: 'self_entry' };
  }

  if (write.kind === 'remove') {
    return target.trust === 'blocked'
      ? { status: 'passkey' }
      : pickNarrowGate(entries, target.placeID, { kind: 'remove' });
  }

  const trust = write.trust ?? target.trust;

  if (trust === target.trust) {
    return { status: 'open' };
  }

  if (
    target.trust === 'blocked' ||
    (trust === 'act' && rankTrust(trust) > rankTrust(target.trust))
  ) {
    return { status: 'passkey' };
  }

  if (rankTrust(trust) > rankTrust(target.trust) || trust === 'self') {
    return { status: 'open' };
  }

  return pickNarrowGate(entries, target.placeID, { kind: 'lower', trust });
}

function pickAddGate(write: Extract<PlaceWrite, { kind: 'add' }>): PlaceGate {
  const isWider =
    write.trust === 'act' ||
    write.trust === 'self' ||
    ((write.key.kind === 'site' || write.key.kind === 'mail_domain') &&
      write.key.subdomains &&
      write.trust !== 'blocked');

  return isWider ? { status: 'passkey' } : { status: 'open' };
}

function pickNarrowGate(
  entries: readonly PlaceEntry[],
  placeID: string,
  request: Parameters<typeof planPlacesNarrow>[2],
): PlaceGate {
  const plan = planPlacesNarrow(entries, placeID, request);

  return plan.status === 'ok' || plan.reason !== 'raises_destination'
    ? { status: 'open' }
    : { status: 'refused', reason: 'raises_destination' };
}
