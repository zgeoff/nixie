interface HeldPlaces {
  readonly kind: 'host' | 'address';
  readonly in: readonly string[];
}

// The sites that an ask or a deny lists, as places of v2, or null when an entry is anything else, such
// as a keyword or a chat handle. In v2 a site catches its subdomains too, so the rule holds at least
// what it held in v1.
export function pickHeldPlaces(destinations: unknown): readonly HeldPlaces[] | null {
  if (!Array.isArray(destinations) || destinations.length === 0) {
    return null;
  }

  const hosts = new Set<string>();
  const addresses = new Set<string>();

  for (const entry of destinations) {
    const host = typeof entry === 'string' ? findHost(entry) : null;

    if (host === null) {
      return null;
    }

    hosts.add(host);

    // v1 compared *.shop.example with the text of an address too, such as robin@mail.shop.example.
    if (String(entry).startsWith('*.')) {
      addresses.add(String(entry).toLowerCase());
    }
  }

  const sites: HeldPlaces = { kind: 'host', in: [...hosts] };

  return addresses.size === 0 ? [sites] : [sites, { kind: 'address', in: [...addresses] }];
}

// a chat handle, such as signal:1234, would read as a site with a port
const HANDLE = /^[a-z][a-z0-9_]*:(?!\/\/)/iu;

// v1 read a site with or without its www., its scheme and its port as one.
function findHost(entry: string): string | null {
  const text = entry.trim().replace(/^\*\./u, '');

  if (/[*@\s\\]|^\+/u.test(text) || HANDLE.test(text)) {
    return null;
  }

  const url = text.includes('://') ? text : `http://${text}`;
  const host = URL.parse(url)?.hostname ?? '';
  const site = host.replace(/\.$/u, '');

  // v1 read www.localhost as localhost and www.com as itself, so neither names one site for sure
  return site === '' || /^www\.[^.]+$/u.test(site) ? null : site.replace(/^www\./u, '');
}
