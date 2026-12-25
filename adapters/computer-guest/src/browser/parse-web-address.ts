// An address in the one form that every later step uses, or null for one that no page is at.
export function parseWebAddress(address: string): string | null {
  const url = URL.parse(address);

  return url !== null && (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : null;
}
