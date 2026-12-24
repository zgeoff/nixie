// The origin of an https address, or null for any other text.
export function parseSecureOrigin(address: string): string | null {
  const url = URL.parse(address);

  return url?.protocol === 'https:' ? url.origin : null;
}
