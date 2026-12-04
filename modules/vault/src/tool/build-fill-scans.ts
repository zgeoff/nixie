import type { makeActionScans } from '@heynixie/connectors/computer';

type Scans = ReturnType<typeof makeActionScans>;

// The scans for the fill, with the entry's own secret left out of a request to one of the entry's
// origins, because the page's form posts the secret there and the generic secret scan would refuse
// every sign-in. The request line that opens the guest's text, or the Host header of the proxy's, names the host. A request to any other host, and every other secret, goes through the scan whole.
export function buildFillScans(scans: Scans, secret: string, origins: readonly string[]): Scans {
  const hosts = new Set(origins.map((origin) => URL.parse(origin)?.host ?? ''));

  return {
    scan: scans.scan,
    scanText: (text) =>
      isForOrigin(text, hosts) ? scans.scanText(text.replaceAll(secret, '')) : scans.scanText(text),
  };
}

function isForOrigin(text: string, hosts: ReadonlySet<string>): boolean {
  const lines = text.split('\n');
  const requestLine = lines[0] ?? '';
  const requestHost = URL.parse(requestLine.slice(requestLine.indexOf(' ') + 1).trim())?.host;
  const hostLine = lines.find((line) => line.toLowerCase().startsWith('host:'));
  const headerHost = hostLine?.slice('host:'.length).trim();
  const host = requestHost === undefined || requestHost === '' ? (headerHost ?? '') : requestHost;

  return hosts.has(host);
}
