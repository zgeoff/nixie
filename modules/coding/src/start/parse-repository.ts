export type ParsedRepository =
  | { readonly kind: 'parsed'; readonly host: string }
  | { readonly kind: 'invalid' };

const REMOTE = /^(?:https:\/\/|ssh:\/\/|[\w.-]+@[\w.-]+:)\S+$/u;
const SHORT_FORM = /^[\w.-]+@(?<host>[\w.-]+):/u;

// The host of a Git remote, from an https or ssh address or from the short form user@host:path.
export function parseRepository(url: string): ParsedRepository {
  if (!REMOTE.test(url)) {
    return { kind: 'invalid' };
  }

  const host = url.includes('://')
    ? (URL.parse(url)?.hostname ?? '')
    : (SHORT_FORM.exec(url)?.groups?.['host'] ?? '');

  return host === '' ? { kind: 'invalid' } : { kind: 'parsed', host: host.toLowerCase() };
}
