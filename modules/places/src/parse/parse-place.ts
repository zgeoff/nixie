import { isPublicSuffix, parseHost } from '@heynixie/place-form';
import type { ParsedPlace, Place } from '../types.ts';
import { parseReachedPlace } from './parse-reached-place.ts';

// Reads the place that you or the assistant gives as text for an entry. An entry that covers
// subdomains can't name a public suffix.
export function parsePlace(text: string): ParsedPlace {
  const trimmed = text.trim();
  const place = parseEntry(trimmed);

  if (place === null || hasSpareWWW(place)) {
    return { kind: 'unreadable' };
  }

  return 'hasSubdomains' in place && place.hasSubdomains && isPublicSuffix(place.host)
    ? { kind: 'public-suffix' }
    : { kind: 'place', place };
}

function parseEntry(text: string): Place | null {
  if (text.startsWith('@')) {
    return parseMailDomain(text.slice(1));
  }

  if (text.startsWith('*.')) {
    const host = parseHost(text.slice('*.'.length));

    return host === null ? null : { kind: 'site', host, hasSubdomains: true };
  }

  return parseReachedPlace(text);
}

const MAIL_HOST = /^[^\s/@:*?#\\]+$/u;

function parseMailDomain(text: string): Place | null {
  const hasSubdomains = text.startsWith('*.');

  const host = (hasSubdomains ? text.slice('*.'.length) : text)
    .normalize('NFC')
    .toLowerCase()
    .replace(/\.$/u, '');

  return MAIL_HOST.test(host) ? { kind: 'mail-domain', host, hasSubdomains } : null;
}

// A site written with www twice still starts with one, so its kept text would read back as another
// site.
function hasSpareWWW(place: Place): boolean {
  return (
    place.kind === 'site' && place.host.startsWith('www.') && parseHost(place.host) !== place.host
  );
}
