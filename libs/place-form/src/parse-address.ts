import { normalizeMailHost } from './normalize-mail-host.ts';

const ADDRESS = /^(?<name>[^@\s/:]+)@(?<host>[^@\s/?#\\]+)$/u;

// An address alone, such as sam@example.org, in lower case and composed letters, with its domain as
// people read it and no dot at the end. Null for any other text, a name around an address included.
export function parseAddress(text: string): string | null {
  const parts = ADDRESS.exec(text.normalize('NFC').trim())?.groups;
  const name = parts?.['name'] ?? '';
  const host = normalizeMailHost(parts?.['host'] ?? '');

  return name === '' || host === '' ? null : `${name.toLowerCase().normalize('NFC')}@${host}`;
}
