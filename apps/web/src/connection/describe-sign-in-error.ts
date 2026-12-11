import { ORPCError } from '@orpc/client';
import { describeAdminError } from '../admin/describe-admin-error';

const words: Readonly<Record<string, string>> = {
  CONSENT_NOT_FOUND:
    'This sign-in is unknown, used or lapsed, so nothing changed. Connect the account again.',
  CONSENT_REFUSED: 'Google did not grant the sign-in, so nothing changed.',
  TOKEN_EXCHANGE_FAILED: 'Google refused the sign-in code, so nothing changed. Connect again.',
  NO_REFRESH_TOKEN: 'Google returned no refresh token, so nothing changed. Connect again.',
  ACCOUNT_MISMATCH: 'This is not the account that the connection reaches, so nothing changed.',
  FORGET_IN_PROGRESS: 'This account is being forgotten. Connect it again later.',
};

// One sentence for a sign-in that did not finish, so nothing fails silently.
export function describeSignInError(error: unknown): string {
  if (error instanceof ORPCError) {
    const code: unknown = error.code;
    const known = typeof code === 'string' ? words[code] : undefined;

    if (known !== undefined) {
      return known;
    }
  }

  return describeAdminError(error);
}
