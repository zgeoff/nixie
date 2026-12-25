// A web address in the form that nixie judges and contacts, or null for any other text. It holds no
// user name and no password, which nixie never sends. A host with a dot at its end is the same site
// under another name, which no rule would match, so the dot goes.
export function parseWebURL(text: string): URL | null {
  const url = URL.parse(text);

  if (url === null || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return null;
  }

  url.username = '';
  url.password = '';
  url.hostname = url.hostname.replace(/\.$/u, '');

  return url;
}
