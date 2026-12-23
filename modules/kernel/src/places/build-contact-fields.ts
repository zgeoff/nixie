import type { DescriptionField, Destination } from '../types.ts';
import { parseContact } from './parse-contact.ts';
import type { ContactPlace } from './types.ts';

interface CardPlaces {
  readonly destinations: readonly Destination[];
  readonly contacts: readonly ContactPlace[] | 'any';
}

// The lines that tell the person answering where the requests go, when that isn't one of the places
// the card already names.
export function buildContactFields(places: CardPlaces): readonly DescriptionField[] {
  if (places.contacts === 'any') {
    return [{ label: 'Contacts', value: 'It can contact any site' }];
  }

  const reached = new Set<string | null>(
    places.destinations
      .filter((place) => place.kind === 'host')
      .map((place) => toPlainOrigin(place.id)),
  );

  return places.contacts
    .filter((contact) => contact.within !== null || !reached.has(contact.origin))
    .map((contact) => ({
      label: 'Contacts',
      value:
        contact.within === null
          ? contact.origin
          : `${contact.origin}, at an address in ${contact.within}`,
    }));
}

// The plain https origin of a site as the feature wrote it, which can be in capitals or another
// script. Null for one with a port of its own, whose contact the card names in full.
function toPlainOrigin(host: string): string | null {
  const parsed = parseContact(`https://${host}`);

  if (parsed.kind === 'invalid') {
    return null;
  }

  const origin = parsed.place.origin;

  return URL.parse(origin)?.port === '' ? origin : null;
}
