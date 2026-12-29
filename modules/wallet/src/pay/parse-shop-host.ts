export function parseShopHost(address: string): string | null {
  const text = address.trim();
  const webAddress = text.includes('://') ? text : `https://${text}`;
  const url = URL.parse(webAddress);

  return url !== null && (url.protocol === 'https:' || url.protocol === 'http:')
    ? url.hostname.replace(/^www\./u, '')
    : null;
}
