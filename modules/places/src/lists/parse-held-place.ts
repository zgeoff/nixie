import { parseReachedPlace } from '../parse/parse-reached-place.ts';
import type { PlaceKind, ReachedPlace } from '../types.ts';

// One place of an action, as rules hands it to a list.
export interface HeldPlace {
  readonly kind: string;
  readonly id: string;
}

const HOST_KINDS: readonly string[] = ['host'];

// The place that an action names, or null for one that no entry can hold: another kind, such as a
// sandbox, or text that nixie can't read as that kind.
export function parseHeldPlace(held: HeldPlace, hostKinds = HOST_KINDS): ReachedPlace | null {
  const kind = pickKind(held.kind, hostKinds);
  const place = kind === null ? null : parseReachedPlace(held.id);

  return place?.kind === kind ? place : null;
}

function pickKind(kind: string, hostKinds: readonly string[]): PlaceKind | null {
  if (kind === 'address') {
    return 'address';
  }

  if (kind === 'phone-number') {
    return 'number';
  }

  return hostKinds.includes(kind) ? 'site' : null;
}
