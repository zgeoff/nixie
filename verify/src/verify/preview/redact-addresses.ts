const urlPattern = /\b[a-z][a-z0-9+.-]*:\/\/[^\s'")]+/giu;

// Text from the preview service with each address taken out, because what `bun verify` prints can
// reach a public pull request. `serviceURL` also covers its host written without a scheme.
export function redactAddresses(text: string, serviceURL: string): string {
  const url = URL.parse(serviceURL);
  const hosts = url === null || url.hostname === '' ? [] : [url.host, url.hostname];

  return hosts.reduce(
    (redacted, host) => redacted.replaceAll(host, '<address>'),
    text.replaceAll(urlPattern, '<address>'),
  );
}
