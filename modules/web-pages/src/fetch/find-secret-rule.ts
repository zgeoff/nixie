import type { PageAddress } from '../address/parse-page-address.ts';
import type { FetchDeps } from './types.ts';

// The rule that a secret in an address matches, or null. A page address holds no login, so the text it
// was given as is scanned too: as written, and as a URL reads it. A key of a known shape is looked for
// in the login alone, because any whole URL with a password has the shape of a secret.
export function findSecretRule(
  deps: Pick<FetchDeps, 'scanText'>,
  given: string,
  address: PageAddress,
): string | null {
  const url = URL.parse(given);
  const written = [given, url?.href ?? given];

  // A line each, so no rule reads the name and the password as a setting and its value.
  const login = `${url?.username ?? ''}\n${url?.password ?? ''}`;

  const found =
    deps.scanText(address.href, { shapes: true, isAddress: true }) ??
    written
      .map((form) => deps.scanText(form, { shapes: false, isAddress: true }))
      .find((match) => match !== null) ??
    deps.scanText(login, { shapes: true });

  return found?.rule ?? null;
}
