import type { PageAddress } from '../address/parse-page-address.ts';
import type { FetchDeps } from './types.ts';

// The rule that a secret in an address matches, or null. A page address holds no login, so the text it
// was given as is scanned too: as written, and as a URL reads it. Only a secret that nixie keeps counts
// there, because any user name with a password has the shape of a secret, and nixie sends neither.
export function findSecretRule(
  deps: Pick<FetchDeps, 'scanText'>,
  given: string,
  address: PageAddress,
): string | null {
  const written = [given, URL.parse(given)?.href ?? given];

  const found =
    deps.scanText(address.href, { shapes: true, isAddress: true }) ??
    written
      .map((form) => deps.scanText(form, { shapes: false, isAddress: true }))
      .find((match) => match !== null);

  return found?.rule ?? null;
}
