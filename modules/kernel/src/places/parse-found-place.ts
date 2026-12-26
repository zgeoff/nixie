import { parseContact } from './parse-contact.ts';
import { parseImpactPlaces } from './parse-impact-places.ts';
import type { ContactPlace, Destination } from './types.ts';

export interface FoundPlace {
  readonly destination: Destination;

  // Where a request to it goes, or none for a destination that is no site.
  readonly contacts: readonly ContactPlace[];
}

export type ParsedFoundPlace =
  | { readonly kind: 'parsed'; readonly found: FoundPlace }
  | { readonly kind: 'invalid'; readonly reason: string };

// A place an attempt found on the way: a URL, such as where a redirect leads, or a destination. The
// reasons leave the URL out, because its path and query can hold a secret.
export function parseFoundPlace(written: string | Destination): ParsedFoundPlace {
  if (typeof written !== 'string') {
    return parseDestination(written);
  }

  const url = URL.parse(written);

  if (url === null) {
    return { kind: 'invalid', reason: 'the place it found is not a whole URL' };
  }

  if (url.username !== '' || url.password !== '') {
    return { kind: 'invalid', reason: 'the place it found has a sign-in in its URL' };
  }

  const contact = parseContact(`${url.protocol}//${url.host}`);

  return contact.kind === 'invalid'
    ? { kind: 'invalid', reason: 'the place it found is not a site that nixie can contact' }
    : {
        kind: 'parsed',
        found: { destination: { kind: 'host', id: url.hostname }, contacts: [contact.place] },
      };
}

function parseDestination(destination: Destination): ParsedFoundPlace {
  const places = parseImpactPlaces({ destinations: [destination] });

  if (places.kind === 'invalid') {
    return places;
  }

  return {
    kind: 'parsed',
    found: { destination, contacts: places.contacts === 'any' ? [] : places.contacts },
  };
}
