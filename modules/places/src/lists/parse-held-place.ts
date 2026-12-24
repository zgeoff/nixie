import { parseAddress } from '../parse/parse-address.ts';
import { parseNumber } from '../parse/parse-number.ts';
import { parseSite } from '../parse/parse-site.ts';
import type { Place } from '../types.ts';

// One place of an action, as rules hands it to a list.
export interface HeldPlace {
  readonly kind: string;
  readonly id: string;
}

export type ParsedHeld =
  | { readonly kind: 'place'; readonly place: Place }

  // a kind of place that no entry can hold, such as a sandbox
  | { readonly kind: 'other' }

  // an address, a number or a site in a form that nixie can't read
  | { readonly kind: 'unreadable' };

const HOST_KINDS: readonly string[] = ['host'];

export function parseHeldPlace(held: HeldPlace, hostKinds = HOST_KINDS): ParsedHeld {
  if (held.kind !== 'address' && held.kind !== 'phone-number' && !hostKinds.includes(held.kind)) {
    return { kind: 'other' };
  }

  const place = parseID(held);

  return place === null ? { kind: 'unreadable' } : { kind: 'place', place };
}

function parseID(held: HeldPlace): Place | null {
  if (held.kind === 'address') {
    return parseAddress(held.id);
  }

  return held.kind === 'phone-number' ? parseNumber(held.id) : parseSite(held.id);
}
