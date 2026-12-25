// The one form that nixie counts, numbers and opens a link in. A text that is no URL stays as it is.
export function toLinkHref(url: string): string {
  return URL.parse(url)?.href ?? url;
}
