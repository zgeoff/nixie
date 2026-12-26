export type ParsedRepository =
  | { readonly kind: 'parsed'; readonly host: string }
  | { readonly kind: 'invalid' };

// Git, curl and a URL parser can take an odd address to different hosts, so it holds only what all three
// read alike. A name never starts with a dash, which ssh takes for an option.
const USER = String.raw`[A-Za-z\d][A-Za-z\d_.-]*`;
const HOST = String.raw`(?<host>[A-Za-z\d][A-Za-z\d.-]*)`;
const PATH = String.raw`[A-Za-z\d_.~/+-]`;

// Neither ignores case, because such a pattern also takes a few letters outside ASCII.
const URL_FORM = new RegExp(
  `^(?:https|ssh)://(?:${USER}@)?${HOST}(?::(?<port>\\d+))?(?:/${PATH}*)?$`,
  'u',
);

const SHORT_FORM = new RegExp(`^${USER}@${HOST}:${PATH}+$`, 'u');

// A URL parser reads such a part as a zero, and git reads it as a name.
const EMPTY_HEX = /(?:^|\.)0x(?:\.|$)/iu;

// The host of a Git remote, from an https or ssh address or from the short form user@host:path. It is
// in lower case, with no dot at its end.
export function parseRepository(url: string): ParsedRepository {
  const written = (URL_FORM.exec(url) ?? SHORT_FORM.exec(url))?.groups;
  const name = written?.['host'] ?? '';
  const port = written?.['port'];

  // It refuses a port that is too high, and gives a host of numbers as the IP address that it means.
  const parsed = URL.parse(`https://${name}${port === undefined ? '' : `:${port}`}`);
  const host = parsed?.hostname.replace(/\.+$/u, '') ?? '';

  return host === '' || EMPTY_HEX.test(name) ? { kind: 'invalid' } : { kind: 'parsed', host };
}
