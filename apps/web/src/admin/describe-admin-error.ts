import { ORPCError } from '@orpc/client';
import { describePasskeyError } from '../passkey/describe-passkey-error';

const words: Readonly<Record<string, string>> = {
  MODEL_KEY_UNKNOWN: 'No model profile names that stored key, so nothing changed. Reload the page.',
  NOT_STARTED: 'The credential store is not ready yet, so nothing changed. Try again in a moment.',
  CONNECTION_NOT_FOUND: 'This connection no longer exists, so nothing changed. Reload the page.',
  CONNECTIONS_NOT_STARTED:
    'nixie has not started its connections yet, so nothing changed. Try again in a moment.',
};

// One sentence for a failed change on the admin page, so nothing fails silently.
export function describeAdminError(error: unknown): string {
  if (!(error instanceof ORPCError)) {
    return describePasskeyError(error);
  }

  const code: unknown = error.code;
  const known = typeof code === 'string' ? words[code] : undefined;

  return known ?? describePasskeyError(error);
}
