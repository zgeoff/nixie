import type { OAuthGrant } from '../use/types.ts';

// Why the address may not have a sign-in's token, or null. Whoever reads a token there can trade it
// for another or end it, so only the service itself calls a provider's own addresses.
export function findGrantRefusal(
  grant: Pick<OAuthGrant, 'authorizeURL' | 'revokeURL' | 'tokenURL'>,
  url: URL,
): string | null {
  const own = [grant.authorizeURL, grant.tokenURL, grant.revokeURL].flatMap((named) =>
    named === undefined ? [] : [toComparedAddress(new URL(named))],
  );

  const path = toComparedPath(url.pathname);

  // A provider's API host may serve an older token endpoint under /oauth2/ too.
  return own.includes(toComparedAddress(url)) || path === '/oauth2' || path.startsWith('/oauth2/')
    ? `the bound fetch refused a request to ${url.origin}${url.pathname}, which only nixie's sign-in calls`
    : null;
}

function toComparedAddress(url: URL): string {
  return `${url.origin}${toComparedPath(url.pathname)}`;
}

// The path that a server may read out of this one, whatever it decodes first: in lower case, with
// no parameters, no dots to follow, and no doubled or last slash.
function toComparedPath(pathname: string): string {
  const kept: string[] = [];

  for (const segment of toDecodedPath(pathname)
    .toLowerCase()
    .split(/[/\\]+/u)) {
    const name = segment.replace(/;.*$/su, '');

    if (name === '..') {
      kept.pop();
    } else if (name !== '' && name !== '.') {
      kept.push(name);
    }
  }

  return `/${kept.join('/')}`;
}

// Decoded until nothing is left to decode. Each round makes the path shorter, so it ends. A letter
// outside ASCII stays as it is, and an escape that is malformed keeps no other from being read.
function toDecodedPath(pathname: string): string {
  const decoded = pathname.replaceAll(/%[0-7][\da-f]/giu, (escaped) =>
    String.fromCodePoint(Number.parseInt(escaped.slice(1), 16)),
  );

  return decoded === pathname ? pathname : toDecodedPath(decoded);
}
