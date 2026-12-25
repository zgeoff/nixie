import { toLoginFreeText } from '../address/to-login-free-text.ts';

// The one form that nixie counts, numbers and opens a link in, with no user name and no password. Any
// other text that is no URL stays as it is.
export function toLinkHref(url: string): string {
  const free = toLoginFreeText(url);

  return URL.parse(free)?.href ?? free;
}
