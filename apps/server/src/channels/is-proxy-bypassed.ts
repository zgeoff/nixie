// Whether a NO_PROXY list exempts the URL's host. Bun's fetch skips even an explicit proxy for such a
// host, so a request that must pass the checking proxy refuses it instead. An entry that the match
// can't read, such as an address range, exempts every address literal, to stay on the safe side.
export function isProxyBypassed(url: string, noProxy: string): boolean {
  const host = new URL(url).hostname.replaceAll(/^\[|\]$/gu, '').toLowerCase();

  const isAddress = /^[\d.]+$/u.test(host) || host.includes(':');

  return noProxy
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== '')
    .some((entry) => isEntryMatch(entry, host, isAddress));
}

function isEntryMatch(entry: string, host: string, isAddress: boolean): boolean {
  if (entry === '*') {
    return true;
  }

  if (entry.includes('/')) {
    return isAddress;
  }

  const bracketed = /^\[(?<address>[^\]]+)\]/u.exec(entry)?.groups?.['address'];
  const isBareIPv6 = (entry.match(/:/gu) ?? []).length > 1;

  const name =
    bracketed ?? (isBareIPv6 ? entry : entry.replace(/^\*?\./u, '').replace(/:\d+$/u, ''));

  return host === name || host.endsWith(`.${name}`);
}
