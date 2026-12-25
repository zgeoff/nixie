// Whether a URL names its port. URL parsing drops a port that is the scheme's default, so an explicit
// :443 shows only in the text.
export function hasExplicitPort(text: string): boolean {
  const authority =
    /^\s*[a-z][\w+.-]*:[/\\]*(?<authority>[^/\\?#]*)/iu.exec(text)?.groups?.['authority'] ?? '';

  const hostAndPort = authority.slice(authority.lastIndexOf('@') + 1).replace(/^\[[^\]]*\]/u, '');

  return /:\d+$/u.test(hostAndPort);
}
