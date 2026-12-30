import { parseContact } from '@heynixie/kernel';
import { isPrivateSourceRange } from './is-private-source-range.ts';
import { pickSourceWithin } from './pick-source-within.ts';

export function parseSourceURL(
  text: string,
  network?: string,
): { readonly url: string; readonly within?: string } | null {
  const url = URL.parse(text);

  if (url === null || url.username !== '' || url.password !== '' || url.hash !== '') {
    return null;
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null;
  }

  const within = pickSourceWithin(url, network);

  if (within === undefined) {
    return url.protocol === 'https:' ? { url: url.href } : null;
  }

  const contact = parseContact({ origin: url.origin, within });
  const parsed = contact.kind === 'parsed' ? contact.place.within : null;

  return parsed !== null && (url.protocol === 'https:' || isPrivateSourceRange(parsed, true))
    ? { url: url.href, within: parsed }
    : null;
}
