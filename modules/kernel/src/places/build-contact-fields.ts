import type { DescriptionField, Destination } from '../types.ts';
import { toSiteHost } from './to-site-host.ts';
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

  const reached = new Set(
    places.destinations
      .filter((place) => place.kind === 'host')
      .map((place) => place.id.toLowerCase()),
  );

  return places.contacts
    .filter(
      (contact) =>
        contact.within !== null ||
        contact.origin !== `https://${toSiteHost(contact.origin)}` ||
        !reached.has(toSiteHost(contact.origin)),
    )
    .map((contact) => ({
      label: 'Contacts',
      value:
        contact.within === null
          ? contact.origin
          : `${contact.origin}, at an address in ${contact.within}`,
    }));
}
