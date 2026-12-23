export interface PasskeyAddress {
  readonly origin: string;

  // The host name that a passkey belongs to.
  readonly rpID: string;
}

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/u;

// The address that browsers keep a passkey under, or null for one that takes none. A passkey needs a
// host name, and https anywhere but on localhost.
export function parsePasskeyAddress(address: string): PasskeyAddress | null {
  const url = URL.parse(address);

  if (url === null) {
    return null;
  }

  const isSecure =
    url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost');

  const isIP = url.hostname.startsWith('[') || IPV4.test(url.hostname);

  return isSecure && !isIP ? { origin: url.origin, rpID: url.hostname } : null;
}
