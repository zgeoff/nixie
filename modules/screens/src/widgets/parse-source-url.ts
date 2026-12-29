import { parseContact } from '@heynixie/kernel';
import { pickSourceWithin } from './pick-source-within.ts';

export function parseSourceURL(
  text: string,
  network?: string,
): { readonly url: string; readonly within?: string } | null {
  const url = URL.parse(text);

  if (url === null || url.username !== '' || url.password !== '' || url.hash !== '') {
    return null;
  }

  const within = pickSourceWithin(url, network);

  if (url.protocol !== 'https:' && (url.protocol !== 'http:' || within === undefined)) {
    return null;
  }

  if (within === undefined) {
    return { url: url.href };
  }

  const contact = parseContact({ origin: url.origin, within });

  return contact.kind === 'parsed' && contact.place.within !== null
    ? { url: url.href, within: contact.place.within }
    : null;
}
