// A host in the one form nixie keeps, as a browser reads it: lower case, with a domain in its own
// letters written in ASCII, and no dot at its end. Null for text that is no host. A port is let go.
export function parseHost(text: string): string | null {
  // A URL parser drops or decodes these, so the host it gives would differ from the text.
  if (/[\s\p{Cc}/\\?#@%*]/u.test(text)) {
    return null;
  }

  const url = URL.parse(`http://${text}`);

  return url === null ? null : toKeptHost(url.hostname);
}

// The host that a URL names, or null when there is none to read.
export function parseURLHost(text: string): string | null {
  const url = URL.parse(text);

  // The parser reads a backslash as a slash, so one in the host part names another host than the text
  // shows. It skips any slashes before the host, so the look starts after them.
  const afterScheme = text.slice(text.indexOf('://') + 3).replace(/^[/\\]+/u, '');
  const hostPart = afterScheme.split(/[/?#]/u)[0] ?? '';

  return url === null || /[\s\\]/u.test(hostPart) ? null : parseHost(url.hostname);
}

// A URL parser lets through signs that no site's name has, such as + and a comma.
const HOST_NAME = /^(?:\[[\da-f:.]+\]|[\da-z_-]+(?:\.[\da-z_-]+)*)$/u;

function toKeptHost(hostname: string): string | null {
  const host = hostname.replace(/\.$/u, '');

  return HOST_NAME.test(host) ? host : null;
}
