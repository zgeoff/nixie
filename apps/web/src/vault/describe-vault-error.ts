import { ORPCError } from '@orpc/client';
import { describePasskeyError } from '../passkey/describe-passkey-error';

const words: Readonly<Record<string, string>> = {
  UNKNOWN_GROUP: 'No group has that name, so nothing changed. Reload the page.',
  ACCOUNT_NOT_FOUND: 'No entry has that ID, so nothing changed. Reload the page.',
  ACCOUNT_FORGOTTEN: 'That entry was forgotten, so nothing changed.',
  GROUP_EXISTS: 'A group has that name already.',
  GROUP_NOT_EMPTY: 'An entry still sits in that group. Move or forget it first.',
  GROUP_IS_DEFAULT: 'The default group cannot be removed. Make another group the default first.',
  WALLET_OFF: 'Card entries need the wallet, which is off in this nixie.',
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
