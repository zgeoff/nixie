import { parseContact } from '../places/parse-contact.ts';

// The origin a request goes to, written as a contact is, or null for a URL no request can use.
export function toRequestOrigin(url: string): string | null {
  const parsed = URL.parse(url);

  if (parsed === null || parsed.username !== '' || parsed.password !== '') {
    return null;
  }

  const contact = parseContact(`${parsed.protocol}//${parsed.host}`);

  return contact.kind === 'parsed' ? contact.place.origin : null;
}
