import type { SecretGuard, makeActionScans } from '@heynixie/connectors/computer';
import { buildSecretForms } from '../guard/build-secret-forms';

type Scans = ReturnType<typeof makeActionScans>;

export interface FillScanFacts {
  // the secrets that the fill types, which the form posts to the entry's own origins
  readonly secrets: readonly string[];
  readonly origins: readonly string[];

  // every secret of the vault, the entries other than this one included
  readonly guard: SecretGuard;
}

const heldReason =
  'the request holds a secret of the vault to a site that is none of its account’s origins, so it was not sent';

// The scans for the fill. A request to one of the entry's origins may carry the fill's secrets, so
// they are left out before the generic scan. Any other request is refused when it holds a secret
// of the fill or of the vault. The proxy's Host header names an http origin.
export function buildFillScans(scans: Scans, facts: FillScanFacts): Scans {
  const forms = facts.secrets.flatMap((secret) => buildSecretForms(secret));

  const origins = new Set(facts.origins.map((origin) => URL.parse(origin)?.origin ?? ''));

  return {
    scan: scans.scan,
    scanText: async (text) => {
      const isOwn = origins.has(pickRequestOrigin(text));
      const checked = isOwn ? removeSecrets(text, forms) : text;

      const verdict = await scans.scanText(checked);

      if (verdict.kind === 'refuse') {
        return verdict;
      }

      const redacted = await facts.guard.redactResult({ text: checked });

      const isVaultSecretHeld = redacted['text'] !== checked;
      const isFillSecretHeld = !isOwn && forms.some((form) => text.includes(form));

      return isVaultSecretHeld || isFillSecretHeld
        ? { kind: 'refuse', reason: heldReason }
        : verdict;
    },
  };
}

function pickRequestOrigin(text: string): string {
  const lines = text.split('\n');
  const requestLine = lines[0] ?? '';
  const requestOrigin = URL.parse(requestLine.slice(requestLine.indexOf(' ') + 1).trim())?.origin;

  if (requestOrigin !== undefined && requestOrigin !== 'null') {
    return requestOrigin;
  }

  const hostLine = lines.find((line) => line.toLowerCase().startsWith('host:'));
  const headerHost = hostLine?.slice('host:'.length).trim();

  return headerHost === undefined ? '' : (URL.parse(`http://${headerHost}`)?.origin ?? '');
}

function removeSecrets(text: string, forms: readonly string[]): string {
  const bare = forms
    .toSorted((left, right) => right.length - left.length)
    .reduce((current, form) => current.replaceAll(form, ''), text);

  // a form body's next field would read as part of an emptied password's value
  const bodyStart = bare.indexOf('\n\n');

  return bodyStart === -1
    ? bare
    : `${bare.slice(0, bodyStart)}${bare.slice(bodyStart).replaceAll('&', '\n')}`;
}
