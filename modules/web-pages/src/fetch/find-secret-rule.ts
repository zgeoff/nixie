import type { PageAddress } from '../address/parse-page-address.ts';
import type { FetchDeps } from './types.ts';

// Look for kept values in the address as given, as nixie sends it, and as a URL parser reads the
// original login. A parser can join parts of a value by dropping a tab, even in a login.
export function findSecretRule(
  deps: Pick<FetchDeps, 'scanText'>,
  given: string,
  address: PageAddress,
): string | null {
  for (const text of new Set([given, address.href, URL.parse(given)?.href ?? given])) {
    const found = deps.scanText(text, { isAddress: true });

    if (found !== null) {
      return found.rule;
    }
  }

  return null;
}
