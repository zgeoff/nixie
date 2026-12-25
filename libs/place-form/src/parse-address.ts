const ADDRESS = /^[^@\s/:]+@[^@\s/?#\\]+$/u;

// An address alone, such as sam@example.org, in lower case and composed letters, with no dot at the end
// of its domain. Null for any other text, a name around an address included.
export function parseAddress(text: string): string | null {
  const address = text.normalize('NFC').trim().toLowerCase().replace(/\.$/u, '');

  return ADDRESS.test(address) ? address : null;
}
