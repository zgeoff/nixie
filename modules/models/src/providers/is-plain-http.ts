const LOOPBACK_PATTERN = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/u;

// Whether a request to the origin crosses a network unsealed. One to nixie's own machine doesn't.
export function isPlainHTTP(origin: string): boolean {
  const url = new URL(origin);

  return url.protocol === 'http:' && !LOOPBACK_PATTERN.test(url.hostname);
}
