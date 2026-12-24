import type { ParsedPlace, Place, PlaceLevel } from '../types.ts';
import { isPublicSuffix } from './is-public-suffix.ts';
import { parseAddress, parseMailHost } from './parse-address.ts';
import { parseHost } from './parse-host.ts';
import { parseNumber } from './parse-number.ts';
import { parseSite } from './parse-site.ts';

// Reads a place that you or the assistant gives as text, for an entry at the level. An entry that covers
// subdomains can't name a public suffix, and a blocked site always covers them.
export function parsePlace(text: string, level: PlaceLevel): ParsedPlace {
  const place = parseText(text.trim());

  if (place === null) {
    return { kind: 'unreadable' };
  }

  return isTooWide(place, level) ? { kind: 'public-suffix' } : { kind: 'place', place };
}

function parseText(text: string): Place | null {
  if (text.includes('://')) {
    return parseSite(text);
  }

  if (text.startsWith('@')) {
    return parseWide(text.slice(1), 'mail-domain');
  }

  if (text.startsWith('*.')) {
    return parseWide(text, 'site');
  }

  // A browser reads bare digits as an IP address, and digits with dashes as a site's name. Whoever writes
  // them means a phone number. A name with no dot or colon is a machine of your own network, spelled in
  // plain letters. Any other letter may stand in for a dash, as the long mark of Japanese does.
  if (!text.startsWith('+') && !/[a-z.:。]/iu.test(text.normalize('NFKC'))) {
    return null;
  }

  return parseNumber(text) ?? parseAddress(text) ?? parseSite(text);
}

const IP_ADDRESS = /^(?:\[.*\]|[\d.]+)$/u;

function parseWide(text: string, kind: 'site' | 'mail-domain'): Place | null {
  const hasSubdomains = text.startsWith('*.');
  const written = hasSubdomains ? text.slice('*.'.length) : text;
  const host = kind === 'site' ? parseHost(written) : parseMailHost(written);

  return host === null || (hasSubdomains && IP_ADDRESS.test(host))
    ? null
    : { kind, host, hasSubdomains };
}

function isTooWide(place: Place, level: PlaceLevel): boolean {
  return (
    (place.kind === 'site' || place.kind === 'mail-domain') &&
    (place.hasSubdomains || (place.kind === 'site' && level === 'blocked')) &&
    isPublicSuffix(place.host)
  );
}
