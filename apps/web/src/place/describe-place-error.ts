import { ORPCError } from '@orpc/client';
import { describePasskeyError } from '../passkey/describe-passkey-error';

const words: Readonly<Record<string, string>> = {
  INVALID_PLACE: 'That text names no website, address, mail domain or number, so nothing changed.',
  NOT_FOUND: 'That place is gone, so nothing changed.',
  NOT_STARTED: 'Places are not ready yet, so nothing changed. Try again in a moment.',
  BROWSER_ACT:
    'The assistant is acting in a browser right now, so this page changed nothing. Try again in a moment.',
  CLIENT_ACTION_ID_REUSED: 'That change was already sent as another one, so nothing changed.',
};

// One sentence for a failed change, so nothing fails silently.
export function describePlaceError(error: unknown): string {
  if (!(error instanceof ORPCError)) {
    return describePasskeyError(error);
  }

  const code: unknown = error.code;
  const data: unknown = error.data;

  if (code === 'KEY_REFUSED' || code === 'NOT_ALLOWED') {
    return readRefusal(data);
  }

  const known = typeof code === 'string' ? words[code] : undefined;

  return known ?? describePasskeyError(error);
}

const keyFaults: Readonly<Record<string, string>> = {
  key_held: 'Another place holds that key already, so nothing changed.',
  public_suffix: 'A key that covers subdomains cannot name a whole public suffix.',
  trust_not_allowed: 'That kind of place cannot take that level.',
  raw_key: 'That key cannot be changed here.',
};

const notAllowed: Readonly<Record<string, string>> = {
  self_entry: 'This is one of your own addresses, and nothing here changes it.',
  raises_destination:
    'That would leave a place at a higher level than before, because another entry covers it.',
};

function readRefusal(data: unknown): string {
  const fault = readField(data, 'fault');
  const reason = readField(data, 'reason');
  const fromFault = fault === null ? undefined : keyFaults[fault];
  const fromReason = reason === null ? undefined : notAllowed[reason];

  return fromFault ?? fromReason ?? 'The place takes no such change, so nothing changed.';
}

function readField(data: unknown, field: string): string | null {
  if (typeof data !== 'object' || data === null || !(field in data)) {
    return null;
  }

  const value: unknown = Reflect.get(data, field);

  return typeof value === 'string' ? value : null;
}
