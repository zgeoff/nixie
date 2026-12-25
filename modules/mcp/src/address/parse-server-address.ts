import { parseContact } from '@heynixie/kernel';

export type ParsedServerAddress =
  | { readonly kind: 'parsed'; readonly url: string }
  | { readonly kind: 'invalid'; readonly reason: string };

// The one reader of an address that the user typed. It gives the address in the one form that is
// then kept, shown and used. A reason never repeats a part of the address,
// which can hold a secret.
export function parseServerAddress(text: string): ParsedServerAddress {
  const url = URL.parse(text);

  // nixie signs in only over https, on its own machine too.
  if (url?.protocol !== 'https:') {
    return {
      kind: 'invalid',
      reason: 'write an https address, such as https://garden.example/mcp',
    };
  }

  // An empty query or fragment leaves its mark in the address alone.
  if (url.username !== '' || url.password !== '' || /[?#]/u.test(url.href)) {
    return {
      kind: 'invalid',
      reason: 'write the address with no user name, password, query or fragment',
    };
  }

  const contact = parseContact(url.origin);

  // Its own reason repeats the host, which can hold a secret.
  if (contact.kind === 'invalid') {
    return {
      kind: 'invalid',
      reason: 'write an address whose host is whole, such as https://garden.example/mcp',
    };
  }

  return { kind: 'parsed', url: `${contact.place.origin}${url.pathname}` };
}
