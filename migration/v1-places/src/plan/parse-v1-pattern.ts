import { formatPlace, parsePlace } from '@heynixie/places';
import type { PlaceAddedClear } from '@heynixie/places';

export interface ReadablePlace {
  readonly text: string;
  readonly kind: PlaceAddedClear['kind'];
}

// Reads a place as v1's rules write it, or gives null for one that v2 can't hold. v1 writes a mail
// domain as *@shop.example, and a chat handle as its channel, a colon and its ID, which would read as
// a site with a port.
export function parseV1Pattern(pattern: string): ReadablePlace | null {
  const text = pattern.trim();

  if (isIPv6(text)) {
    return toReadable(`[${text}]`);
  }

  if (/^[a-z][a-z0-9_]*:(?!\/\/)/iu.test(text)) {
    return null;
  }

  const written = text.startsWith('*@') ? text.slice(1) : text;

  // a star anywhere else matched part of a name in v1, and no entry can
  return written.replace(/^@?\*\./u, '').includes('*') ? null : toReadable(written);
}

// v1 keeps an IPv6 site without its brackets.
function isIPv6(text: string): boolean {
  return /^[\da-f.]*:[\da-f.]*:[\da-f:.]*$/iu.test(text);
}

function toReadable(text: string): ReadablePlace | null {
  const parsed = parsePlace(text);

  return parsed.kind === 'place'
    ? { text: formatPlace(parsed.place), kind: parsed.place.kind }
    : null;
}
