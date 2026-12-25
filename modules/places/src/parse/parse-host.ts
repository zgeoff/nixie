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
  const host = toPlainIPv4(hostname.replace(/\.$/u, ''));

  return HOST_NAME.test(host) ? host : null;
}

// The two IPv6 forms that carry a request to an IPv4 address, as a URL parser writes them.
const CARRIED_IPV4 = /^\[(?:::ffff|64:ff9b:)(?::[\da-f]{1,4}){2}\]$/u;

// An IPv4 address written as an IPv6 one reaches the same machine, so it is the same place.
function toPlainIPv4(host: string): string {
  if (!CARRIED_IPV4.test(host)) {
    return host;
  }

  const halves = host.slice(1, -1).split(':').slice(-2);

  return halves
    .map((half) => Number.parseInt(half, 16))
    .flatMap((half) => [Math.floor(half / 256), half % 256])
    .join('.');
}
