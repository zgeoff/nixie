import type { SecretGuard } from '@heynixie/connectors/computer';
import { isShortCode } from './build-secret-pattern';
import type { SecretHolder, SecretHolderReader } from './make-secret-holder-reader';
import { redactSecretsInObject } from './redact-secrets-in-object';

// Keeps each vault secret out of what the model reads and out of a URL that leaves for another site
export function createVaultGuard(holders: SecretHolderReader): SecretGuard {
  return {
    redactResult: async (result) => {
      const found = await holders.read();

      return found.length === 0
        ? result
        : redactSecretsInObject(
            result,
            found.map((holder) => holder.secret),
          );
    },
    readURLRefusal: async (url) => {
      const found = await holders.read();

      return pickURLRefusal(url, found);
    },
  };
}

// The reason to refuse a request to this URL: it carries a secret, in the clear or encoded, and its
// origin is none of the entry's
function pickURLRefusal(url: string, holders: readonly SecretHolder[]): string | null {
  const origin = URL.parse(url)?.origin ?? null;

  const leaking = holders.find(
    (holder) =>
      !isShortCode(holder.secret) &&
      !holder.origins.some((allowed) => allowed === origin) &&
      isCarried(url, holder.secret),
  );

  return leaking === undefined
    ? null
    : 'the URL carries a secret of the vault to a site that is none of its account’s origins, so it was not requested';
}

function isCarried(url: string, secret: string): boolean {
  return (
    url.includes(secret) ||
    url.includes(encodeURIComponent(secret)) ||
    safeDecode(url).includes(secret)
  );
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
