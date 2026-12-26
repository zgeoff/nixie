// The one form that nixie counts, numbers and opens a link in. It keeps a user name and a password, so a
// fetch can refuse a link that holds a secret there. Any text that is no URL stays as it is.
export function toLinkHref(url: string): string {
  return URL.parse(url)?.href ?? url;
}
