export type ParsedRepository =
  | { readonly kind: 'parsed'; readonly host: string }
  | { readonly kind: 'invalid' };

// Git, curl and a URL parser each read an odd address in their own way, and could go to another host
// than the one the rules judge. So an address holds only the characters that all three read alike. A
// name starts with a letter or a digit, because ssh takes one with a dash for an option.
const USER = String.raw`[a-z\d][\w.-]*`;
const HOST = String.raw`(?<host>[a-z\d][a-z\d.-]*)`;
const PATH = String.raw`[\w.~/+-]`;

const URL_FORM = new RegExp(`^(?:https|ssh)://(?:${USER}@)?${HOST}(?::\\d+)?(?:/${PATH}*)?$`, 'iu');
const SHORT_FORM = new RegExp(`^${USER}@${HOST}:${PATH}+$`, 'iu');

// The host of a Git remote, from an https or ssh address or from the short form user@host:path. It is
// in lower case, with no dot at its end.
export function parseRepository(url: string): ParsedRepository {
  const written = (URL_FORM.exec(url) ?? SHORT_FORM.exec(url))?.groups?.['host'];
  const parsed = URL.parse(`https://${written ?? ''}`);
  const host = parsed?.hostname.replace(/\.+$/u, '') ?? '';

  return host === '' ? { kind: 'invalid' } : { kind: 'parsed', host };
}
