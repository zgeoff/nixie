import { isPublicAddress } from './is-public-address.ts';
import { parseIPAddress } from './parse-ip-address.ts';
import { toBareHost } from './to-bare-host.ts';

// Whether a host, as a URL holds it, may be on the global internet by its text alone: a public address,
// or a name with a dot in it. What a name resolves to is checked at each connection.
export function isPublicHost(hostname: string): boolean {
  const host = toBareHost(hostname);
  const address = parseIPAddress(host);

  return address === null ? host.replace(/\.$/u, '').includes('.') : isPublicAddress(address);
}
