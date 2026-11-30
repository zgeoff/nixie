import type { DestinationToken } from '@heynixie/policy/place';
import { collectDestinationTokens } from '@heynixie/policy/place';

export function findMissingToken(text: string, quote: string): DestinationToken | null {
  return collectMissingTokens(text, quote)[0] ?? null;
}

function collectMissingTokens(text: string, quote: string): readonly DestinationToken[] {
  const hosts = new Set(collectDestinationTokens(quote).map((token) => getHost(token)));

  return collectUnkeyedTokens(text, quote).filter(
    (token) => !(token.kind === 'domain' && hosts.has(token.key)),
  );
}

// The tokens of the text that the quote does not hold under the same kind and key, with no leniency
// for the host of a quoted URL or email address.
export function collectUnkeyedTokens(text: string, quote: string): readonly DestinationToken[] {
  const quoted = collectDestinationTokens(quote);

  const keys = new Set(quoted.map((token) => `${token.kind}:${token.key}`));

  const numbers = new Set(
    quoted
      .filter((token) => isNumberKind(token))
      .flatMap((token) => (token.part === undefined ? [token.key] : [token.key, token.part])),
  );

  return collectDestinationTokens(text).filter(
    (token) =>
      !keys.has(`${token.kind}:${token.key}`) && !(isNumberKind(token) && numbers.has(token.key)),
  );
}

function isNumberKind(token: DestinationToken): boolean {
  return token.kind === 'telephone' || token.kind === 'account';
}

function getHost(token: DestinationToken): string {
  if (token.kind === 'email') {
    return token.key.slice(token.key.indexOf('@') + 1);
  }

  if (token.kind === 'url') {
    return token.key.replace(/^https?:\/\//u, '').split(/[/?#]/u)[0] ?? '';
  }

  return token.key;
}
