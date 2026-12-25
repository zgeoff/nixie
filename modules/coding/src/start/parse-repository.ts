export type ParsedRepository =
  | { readonly kind: 'parsed'; readonly host: string }
  | { readonly kind: 'invalid' };

// Git, curl and a URL parser each read an odd address in their own way, and could go to another host
// than the one the rules judge. So the part before the path holds only what all three read alike, and
// the path holds no backslash and no bracket, because git reads one after an @ as the host.
const URL_FORM =
  /^(?:https|ssh):\/\/(?:[\w.~:+-]+@)?(?<host>[^\s/?#@:%\\[\]]+)(?::\d+)?(?:\/[^\s\\[\]]*)?$/u;

const SHORT_FORM = /^[\w.-]+@(?<host>[\w.-]+):[^\s\\[\]]+$/u;
const ENCODED_BRACKET = /%5[bd]/iu;

// The host of a Git remote, from an https or ssh address or from the short form user@host:path. It is
// in lower case, with no dot at its end.
export function parseRepository(url: string): ParsedRepository {
  const written = ENCODED_BRACKET.test(url) ? null : (URL_FORM.exec(url) ?? SHORT_FORM.exec(url));
  const parsed = URL.parse(`https://${written?.groups?.['host'] ?? ''}`);
  const host = parsed?.hostname.replace(/\.+$/u, '') ?? '';

  return host === '' ? { kind: 'invalid' } : { kind: 'parsed', host };
}
