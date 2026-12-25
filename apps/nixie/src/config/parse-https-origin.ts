// The https address of an outside service, or null for one with more than a host and a port.
export function parseHTTPSOrigin(text: string): string | null {
  const url = URL.parse(text);

  return url?.protocol === 'https:' && url.href === `${url.origin}/` ? url.origin : null;
}
