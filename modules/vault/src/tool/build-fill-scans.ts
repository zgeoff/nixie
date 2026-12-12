import type { makeActionScans } from '@heynixie/connectors/computer';
import { buildGuardedForms, hasMarkedForm, scrubMarkedText } from '@heynixie/egress/credential';
import type { MarkedForm } from '@heynixie/egress/credential';
import type { VaultGuard } from '../types';

type Scans = ReturnType<typeof makeActionScans>;

export interface FillScanFacts {
  // the secrets that the fill types, which the form posts to the entry's own origins
  readonly secrets: readonly string[];

  // a card's code that the fill types, which counts only in a request's query or body
  readonly codes?: readonly string[];

  // the origins that a password's form posts to, which a request may carry the fill's secrets to
  readonly origins?: readonly string[];

  // For a card: the fill's secrets may leave in a request that comes from the page or from a frame
  // that holds a picked field. A request comes from the origin in its `Origin` header, or from the
  // top frame when it has none and goes to the top frame's origin.
  readonly sender?: {
    readonly top: string;
    readonly picked: () => readonly string[];
  };

  // every secret of the vault, the entries other than this one included
  readonly guard: Pick<VaultGuard, 'probeSecretHeld' | 'minChars'>;
}

const heldReason =
  'the request holds a secret of the vault to a site that is none of its account’s origins, so it was not sent';

// The scans for the fill. A request to one of the entry's origins may carry the fill's secrets, so
// they are left out before the generic scan. Any other request is refused when it holds a secret
// of the fill or of the vault. The proxy's Host header names an http origin.
export function buildFillScans(scans: Scans, facts: FillScanFacts): Scans {
  const codes = facts.codes ?? [];
  const minChars = facts.guard.minChars;

  const secretForms = buildGuardedForms(
    facts.secrets.map((value) => ({ value, kind: 'text' as const, marker: '' })),
    minChars,
  );

  const codeForms = buildGuardedForms(
    codes.map((value) => ({ value, kind: 'card_code' as const, marker: '' })),
    minChars,
  );

  const pattern = [...secretForms, ...codeForms];

  const origins = new Set((facts.origins ?? []).map((origin) => URL.parse(origin)?.origin ?? ''));

  return {
    scan: scans.scan,

    // the cookie scan refuses any stored secret, the fill's own included
    scanCookies: scans.scanCookies,
    scanText: async (text) => {
      const isOwn =
        facts.sender === undefined
          ? origins.has(pickRequestOrigin(text))
          : isSentFromPage(text, facts.sender);

      const checked = isOwn ? removeSecrets(text, pattern) : text;

      const verdict = await scans.scanText(checked);

      if (verdict.kind === 'refuse') {
        return verdict;
      }

      const isVaultSecretHeld = await facts.guard.probeSecretHeld({
        text: checked,
        codeText: pickCodeText(checked),
      });

      const isFillSecretHeld =
        !isOwn &&
        (hasMarkedForm(text, secretForms) || hasMarkedForm(pickCodeText(text), codeForms));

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

function isSentFromPage(text: string, sender: NonNullable<FillScanFacts['sender']>): boolean {
  const top = URL.parse(sender.top)?.origin ?? '';
  const sentFrom = pickOriginHeader(text);

  if (sentFrom === null) {
    return pickRequestOrigin(text) === top;
  }

  return [top, ...sender.picked()].some((origin) => (URL.parse(origin)?.origin ?? '') === sentFrom);
}

// The origin in the request's `Origin` header, or null when it has none. A header's name has any case.
function pickOriginHeader(text: string): string | null {
  const headerEnd = text.indexOf('\n\n');
  const head = headerEnd === -1 ? text : text.slice(0, headerEnd);

  for (const line of head.split('\n').slice(1)) {
    const colon = line.indexOf(':');

    if (colon !== -1 && line.slice(0, colon).trim().toLowerCase() === 'origin') {
      return URL.parse(line.slice(colon + 1).trim())?.origin ?? line.slice(colon + 1).trim();
    }
  }

  return null;
}

function removeSecrets(text: string, forms: readonly MarkedForm[]): string {
  const bare = forms.length === 0 ? text : scrubMarkedText(text, forms);

  // a form body's next field would read as part of an emptied password's value
  const bodyStart = bare.indexOf('\n\n');

  return bodyStart === -1
    ? bare
    : `${bare.slice(0, bodyStart)}${bare.slice(bodyStart).replaceAll('&', '\n')}`;
}

// The query of the request's URL and its body, where a form sends a card's code. A path or a header,
// such as an asset's name or a length, may hold the same few digits by chance.
function pickCodeText(text: string): string {
  const bodyStart = text.indexOf('\n\n');
  const requestLine = text.split('\n')[0] ?? '';
  const query = URL.parse(requestLine.slice(requestLine.indexOf(' ') + 1).trim())?.search ?? '';

  return bodyStart === -1 ? query : `${query}\n${text.slice(bodyStart + 2)}`;
}
