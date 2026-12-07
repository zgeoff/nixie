import { ORPCError } from '@orpc/client';
import { describePasskeyError } from '../passkey/describe-passkey-error';

const words: Readonly<Record<string, string>> = {
  UNKNOWN_GROUP: 'No group has that name, so nothing changed. Reload the page.',
  ACCOUNT_NOT_FOUND: 'No entry has that ID, so nothing changed. Reload the page.',
  ACCOUNT_FORGOTTEN: 'That entry was forgotten, so nothing changed.',
  GROUP_EXISTS: 'A group has that name already.',
  GROUP_NOT_EMPTY: 'An entry still sits in that group. Move or forget it first.',
  GROUP_IS_DEFAULT: 'The default group cannot be removed. Make another group the default first.',
  NO_PRF:
    'Your passkey returned no PRF output, so it cannot lock or open an entry. Nothing changed. Try another passkey.',
  PRF_MISMATCH: 'The PRF output did not come from the passkey that answered. Nothing changed.',
  NO_COPY: 'That passkey holds no copy of this entry, so nothing changed. Tap a passkey that does.',
  KEY_MISMATCH:
    'The key that your passkey opened does not open this entry, so nothing changed. Reload the page and try again.',
  NO_LOCK_KEY: 'The vault has no lock key yet, so nothing changed.',
  LOCK_KEY_EXISTS:
    'The vault lock key changed while you were setting up, so nothing changed. Try again.',
  LAST_COPY:
    'That passkey holds the only copy of the vault lock key, so its copy was not replaced. Nothing changed.',
  ALREADY_LOCKED: 'This entry is locked already.',
  NOT_LOCKED: 'This entry is not locked.',
  ALREADY_COPY: 'That passkey opens this entry already. Tap a different passkey to add.',
  WALLET_OFF: 'Card entries need the wallet, which is off in this nixie.',
  BAD_BUDGET: 'The monthly budget must be an amount above 0 in US dollars, such as 65.00.',
  WRONG_KIND: 'That change does not fit this kind of entry, so nothing changed.',
};

// One sentence for a failed call on the vault page, so nothing fails silently.
export function describeVaultError(error: unknown): string {
  if (!(error instanceof ORPCError)) {
    return describePasskeyError(error);
  }

  const code: unknown = error.code;
  const known = typeof code === 'string' ? words[code] : undefined;

  return known ?? describePasskeyError(error);
}
