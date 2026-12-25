// A web address in the one form that every check compares and that the browser gets, or null for
// anything else. A user name or a password in it is refused, because no card would show it apart.
export function parseWebAddress(text: string): string | null {
  const url = URL.parse(text.trim());

  return url !== null &&
    (url.protocol === 'https:' || url.protocol === 'http:') &&
    url.username === '' &&
    url.password === ''
    ? url.href
    : null;
}
