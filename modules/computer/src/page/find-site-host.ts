// The host of a web address as a rule names it, or null for a page that is no web page. A blob is on the
// site whose page made it.
export function findSiteHost(address: string): string | null {
  const url = URL.parse(address);
  const site = url?.protocol === 'blob:' ? URL.parse(url.origin) : url;

  return site !== null && (site.protocol === 'https:' || site.protocol === 'http:')
    ? site.hostname
    : null;
}
