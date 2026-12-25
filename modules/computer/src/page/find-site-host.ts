// The host of a web address as a rule names it, or null for a page that is no web page.
export function findSiteHost(address: string): string | null {
  const url = URL.parse(address);

  return url !== null && (url.protocol === 'https:' || url.protocol === 'http:')
    ? url.hostname
    : null;
}
