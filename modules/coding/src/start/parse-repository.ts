import { parseHost } from '@heynixie/place-form';

export type ParsedRepository =
  | { readonly kind: 'parsed'; readonly host: string }
  | { readonly kind: 'invalid' };

// Git, curl and a URL parser each read an odd address in their own way, such as one with a backslash
// or a percent sign before its path, and could go to another host than the one the rules judge. So
// the part before the path holds only what all three read alike.
const URL_FORM =
  /^(?:https|ssh):\/\/(?:[\w.~:+-]+@)?(?<host>[^\s/?#@:%\\]+)(?::\d+)?(?:\/[^\s\\]*)?$/u;

const SHORT_FORM = /^[\w.-]+@(?<host>[\w.-]+):[^\s\\]+$/u;

// The host of a Git remote, from an https or ssh address or from the short form user@host:path, in
// the one form that nixie compares hosts in.
export function parseRepository(url: string): ParsedRepository {
  const written = URL_FORM.exec(url) ?? SHORT_FORM.exec(url);
  const host = parseHost(written?.groups?.['host'] ?? '');

  return host === null ? { kind: 'invalid' } : { kind: 'parsed', host };
}
