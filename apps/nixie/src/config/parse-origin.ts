// The address that a browser opens, or null for one with more than a scheme, a host and a port. It is
// https anywhere but on localhost, because a browser uses no passkey on any other page.
export function parseOrigin(text: string): string | null {
  const url = URL.parse(text);

  if (url === null) {
    return null;
  }

  const isSafe =
    url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost');

  return isSafe && url.href === `${url.origin}/` ? url.origin : null;
}
