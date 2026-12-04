import type { SecretGuard } from '@heynixie/connectors/computer';
import type { JSONObject, JSONValue } from '@heynixie/log/records';
import type { SecretHolder, SecretHolderReader } from './make-secret-holder-reader';

// Keeps each vault secret out of what the model reads and out of a URL that leaves for another site
export function createVaultGuard(holders: SecretHolderReader): SecretGuard {
  return {
    redactResult: async (result) => {
      const found = await holders.read();

      return found.length === 0 ? result : redactObject(result, found);
    },
    readURLRefusal: async (url) => {
      const found = await holders.read();

      return pickURLRefusal(url, found);
    },
  };
}

function redactObject(value: JSONObject, holders: readonly SecretHolder[]): JSONObject {
  return Object.fromEntries(
    Object.entries(value).map(([name, entry]) => [name, redactValue(entry, holders)]),
  );
}

function redactValue(value: JSONValue, holders: readonly SecretHolder[]): JSONValue {
  if (typeof value === 'string') {
    return redactText(value, holders);
  }

  if (isList(value)) {
    return value.map((item) => redactValue(item, holders));
  }

  if (value !== null && typeof value === 'object') {
    return redactObject(value, holders);
  }

  return value;
}

const dots = '••••••••';

// Longest secret first, so a secret that holds another is dotted out whole
function redactText(text: string, holders: readonly SecretHolder[]): string {
  return holders
    .map((holder) => holder.secret)
    .toSorted((left, right) => right.length - left.length)
    .reduce((current, secret) => current.replaceAll(secret, dots), text);
}

function isList(value: JSONValue): value is readonly JSONValue[] {
  return Array.isArray(value);
}

// The reason to refuse a request to this URL: it carries a secret, in the clear or encoded, and its
// origin is none of the entry's
function pickURLRefusal(url: string, holders: readonly SecretHolder[]): string | null {
  const origin = URL.parse(url)?.origin ?? null;

  const leaking = holders.find(
    (holder) =>
      !holder.origins.some((allowed) => allowed === origin) && isCarried(url, holder.secret),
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
