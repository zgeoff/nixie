import { buildGuardedForms, hasMarkedForm, scrubMarkedText } from '@heynixie/egress/credential';
import type { GuardedValue } from '@heynixie/egress/credential';
import type { VaultGuard } from '../types';
import type { SecretHolder, SecretHolderReader } from './make-secret-holder-reader';
import { pickRequestOrigin } from './pick-request-origin';

// Keeps each vault secret out of what the model reads and out of a URL that leaves for another site.
// A password shorter than the minimum is never matched, as the one minimum of every scrub says.
export function createVaultGuard(holders: SecretHolderReader, minChars: number): VaultGuard {
  return {
    minChars,
    probeSecretHeld: async (scan) => {
      const found = await holders.read();

      const textValues = toGuardedValues(found.filter((holder) => !holder.isCardCode));
      const codeValues = toGuardedValues(found.filter((holder) => holder.isCardCode));
      const secrets = buildGuardedForms(textValues, minChars);
      const codes = buildGuardedForms(codeValues, minChars);

      return hasMarkedForm(scan.text, secrets) || hasMarkedForm(scan.codeText, codes);
    },
    readGuardedValues: async () => {
      const found = await holders.read();

      return toGuardedValues(found);
    },
    readScrubber: async (extra = []) => {
      const found = await holders.read();

      const forms = buildGuardedForms([...toGuardedValues(found), ...extra], minChars);

      return (text) => (forms.length === 0 ? text : scrubMarkedText(text, forms));
    },
    readURLRefusal: async (url) => {
      const found = await holders.read();

      return pickURLRefusal(url, found, minChars);
    },
    probeBrowserSecret: async (text) => {
      const found = await holders.read();

      const origin = pickRequestOrigin(text);

      return found.some(
        (holder) =>
          !holder.isCardCode &&
          (holder.part !== 'password' || !holder.origins.includes(origin)) &&
          isCarried(text, holder, minChars),
      );
    },
  };
}

function toGuardedValues(holders: readonly SecretHolder[]): readonly GuardedValue[] {
  return holders.map((holder) => ({
    value: holder.secret,
    kind: pickKind(holder),
    marker: holder.marker,
  }));
}

function pickKind(holder: SecretHolder): GuardedValue['kind'] {
  if (holder.isCardCode) {
    return 'card_code';
  }

  return holder.part === 'card number' ? 'card_number' : 'text';
}

// The reason to refuse a request to this URL: it carries a secret, in the clear or encoded, and its
// origin is none of the entry's
function pickURLRefusal(
  url: string,
  holders: readonly SecretHolder[],
  minChars: number,
): string | null {
  const origin = URL.parse(url)?.origin ?? null;

  const leaking = holders.find(
    (holder) =>
      !holder.isCardCode &&
      !holder.origins.some((allowed) => allowed === origin) &&
      isCarried(url, holder, minChars),
  );

  return leaking === undefined
    ? null
    : 'the URL carries a secret of the vault to a site that is none of its account’s origins, so it was not requested';
}

function isCarried(url: string, holder: SecretHolder, minChars: number): boolean {
  const forms = buildGuardedForms(toGuardedValues([holder]), minChars);

  return hasMarkedForm(url, forms) || hasMarkedForm(safeDecode(url), forms);
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
