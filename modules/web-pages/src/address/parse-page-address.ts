import { parseContact } from '@heynixie/kernel';
import { hasExplicitPort } from './has-explicit-port.ts';

// The address of a page. The rules, the secret scan and the request all take what is here, so none
// judges a form that another doesn't use.
export interface PageAddress {
  // The whole URL, as nixie sends it.
  readonly href: string;

  // As a rule names it: in lower case and ASCII, with no port.
  readonly host: string;

  // The host with any port, which a pause is for.
  readonly site: string;

  // The scheme, the host and the port, for each way that the request may go. The first goes first.
  readonly origins: readonly string[];
}

export type ParsedAddress =
  | { readonly kind: 'address'; readonly address: PageAddress }
  | { readonly kind: 'invalid'; readonly reason: string };

export function parsePageAddress(text: string): ParsedAddress {
  const url = URL.parse(text);

  if (url === null || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return { kind: 'invalid', reason: 'nixie reads only a whole http or https address' };
  }

  if (url.username !== '' || url.password !== '') {
    return { kind: 'invalid', reason: 'the address holds a user name or a password' };
  }

  const contact = parseContact(`${url.protocol}//${url.host}`);

  if (contact.kind === 'invalid') {
    return { kind: 'invalid', reason: 'the address names no site that nixie can contact' };
  }

  const origin = contact.place.origin;
  const isPlain = url.protocol === 'http:' && !hasExplicitPort(text);

  return {
    kind: 'address',
    address: {
      href: url.href,
      host: url.hostname,
      site: url.host,
      origins: isPlain ? [`https://${url.host}`, origin] : [origin],
    },
  };
}
