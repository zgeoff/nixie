import type { PageAddress } from '../address/parse-page-address.ts';
import type { FetchDeps } from './types.ts';

// The rule that a secret in an address matches, or null. A page address holds no login, so the text it
// was given as is scanned too: as written, and as a URL reads it.
export function findSecretRule(
  deps: Pick<FetchDeps, 'scanText'>,
  given: string,
  address: PageAddress,
): string | null {
  const forms = new Set([given, URL.parse(given)?.href ?? given, address.href]);

  for (const form of forms) {
    const found = deps.scanText(form, { shapes: true, isAddress: true });

    if (found !== null) {
      return found.rule;
    }
  }

  return null;
}
