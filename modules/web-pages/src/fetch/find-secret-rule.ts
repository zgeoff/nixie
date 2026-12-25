import type { PageAddress } from '../address/parse-page-address.ts';
import type { FetchDeps } from './types.ts';

// The rule that a secret in an address matches, or null. A page address holds no login, so the text it
// was given as is scanned too. As a URL reads that text, only a secret that nixie keeps counts, because
// a URL encodes a placeholder such as {token}, which then has the shape of a password.
export function findSecretRule(
  deps: Pick<FetchDeps, 'scanText'>,
  given: string,
  address: PageAddress,
): string | null {
  const found =
    deps.scanText(given, { shapes: true, isAddress: true }) ??
    deps.scanText(address.href, { shapes: true, isAddress: true }) ??
    deps.scanText(URL.parse(given)?.href ?? given, { shapes: false, isAddress: true });

  return found?.rule ?? null;
}
