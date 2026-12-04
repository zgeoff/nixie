import { store } from './store';

// Whether the tap of an earlier answer still covers a check, as the host reports it. The window lasts
// until a test closes it, and a check that adds or removes a passkey, or that reads a vault secret, is never covered.
export function isMockPasskeyWindowOpen(kind: string): boolean {
  return (
    kind !== 'register' &&
    kind !== 'revoke' &&
    kind !== 'locked_answer' &&
    store.passkeyChecks.all().some((check) => check.isCovering)
  );
}
