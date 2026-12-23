import type { Contact, Destination } from '../types.ts';
import { parseContact } from './parse-contact.ts';
import { toSiteHost } from './to-site-host.ts';
import type { ContactPlace } from './types.ts';

interface NamedPlaces {
  readonly destinations: readonly Destination[];
  readonly contacts?: readonly Contact[] | 'any';
}

export type ImpactPlaces =
  | {
      readonly kind: 'parsed';
      readonly destinations: readonly Destination[];
      readonly contacts: readonly ContactPlace[] | 'any';
    }
  | { readonly kind: 'invalid'; readonly reason: string };

// The places an action names, as the rules judge them: with no contacts, plain https at each site it
// reaches, and with contacts alone, their hosts as what it reaches.
export function parseImpactPlaces(named: NamedPlaces): ImpactPlaces {
  if (named.contacts === 'any') {
    return { kind: 'parsed', destinations: named.destinations, contacts: 'any' };
  }

  const written =
    named.contacts ??
    named.destinations
      .filter((place) => place.kind === 'host')
      .map((place) => `https://${place.id}`);

  const contacts = new Map<string, ContactPlace>();

  for (const contact of written) {
    const parsed = parseContact(contact);

    if (parsed.kind === 'invalid') {
      return parsed;
    }

    contacts.set(JSON.stringify([parsed.place.origin, parsed.place.within]), parsed.place);
  }

  const places = [...contacts.values()];

  const hosts = new Set(places.map((place) => toSiteHost(place.origin)));

  return {
    kind: 'parsed',
    destinations:
      named.destinations.length > 0
        ? named.destinations
        : [...hosts].map((id) => ({ kind: 'host', id })),
    contacts: places,
  };
}
