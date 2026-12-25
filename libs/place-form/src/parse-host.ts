import { isPublicSuffix } from './is-public-suffix.ts';

const WRITTEN_HOST = /^[^\s/@?#\\]+$/u;

// The host that a URL, or a host with an optional port, names. It is written as a browser reads it: in
// lower case, with other letters in their xn-- form, and with no dot at its end. One leading www. goes
// too. Null for text that names no host.
export function parseHost(text: string): string | null {
  // A URL parser reads a URL as it stands, so the text goes in with its letters as they came.
  if (text.includes('://')) {
    return parseURLHost(text.trim());
  }

  const trimmed = text.normalize('NFC').trim();

  return WRITTEN_HOST.test(trimmed) ? parseHostname(`http://${trimmed}`) : null;
}

// A URL parser reads a backslash as a slash, so one in the host part names another host than the text
// shows. The parser skips any slashes before the host, so the look starts after them.
function parseURLHost(url: string): string | null {
  const afterScheme = url.slice(url.indexOf('://') + 3).replace(/^[/\\]+/u, '');
  const hostPart = afterScheme.split(/[/?#]/u)[0] ?? '';

  return hostPart.includes('\\') ? null : parseHostname(url);
}

function parseHostname(url: string): string | null {
  const host = URL.parse(url)?.hostname.toLowerCase().replace(/\.$/u, '');

  return host === undefined || host === '' ? null : dropWWW(host);
}

function dropWWW(host: string): string {
  const rest = host.startsWith('www.') ? host.slice('www.'.length) : '';

  return rest === '' || isPublicSuffix(rest) ? host : rest;
}
