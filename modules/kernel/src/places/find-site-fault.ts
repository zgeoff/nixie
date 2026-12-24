import type { Destination } from '../types.ts';
import { parseContact } from './parse-contact.ts';
import { toSiteHost } from './to-site-host.ts';

// Why a destination that names a site isn't written in the one form that every check, card and record
// compares as text, or null when it is, and for a destination that is no site. A site is refused and
// never rewritten, because whoever reads the action's input again would find the first form.
export function findSiteFault(place: Destination): string | null {
  if (place.kind === 'host') {
    const parsed = parseContact(`https://${place.id}`);

    return parsed.kind === 'parsed' && toSiteHost(parsed.place.origin) === place.id
      ? null
      : `${place.id} is not a host as nixie compares it: write it in lower case and ASCII, such as shop.example, with no scheme, user name, port or path`;
  }

  // An ID of the kind origin that is no URL names no site.
  const isSite =
    place.kind === 'payment-frame' || (place.kind === 'origin' && URL.canParse(place.id));

  if (!isSite) {
    return null;
  }

  const parsed = parseContact(place.id);

  return parsed.kind === 'parsed' && parsed.place.origin === place.id
    ? null
    : `${place.id} is not an origin as nixie compares it: write it in lower case and ASCII, such as https://pay.example, with no user name, usual port or path`;
}
