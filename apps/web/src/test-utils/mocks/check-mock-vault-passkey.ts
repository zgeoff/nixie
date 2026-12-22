// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { isMockPasskeyWindowOpen } from './is-mock-passkey-window-open';
import { store } from './store';

interface VaultPasskeyErrors {
  readonly NO_PASSKEY: () => Error;
  readonly PASSKEY_REQUIRED: () => Error;
}

interface VaultPasskeyCheck {
  readonly kind: 'vault_write' | 'locked_answer';
  readonly target: string;
}

// The passkey check of a vault call: a live passkey, and an assertion unless the window of an earlier
// tap covers the check. A reveal is never covered by a window.
export async function checkMockVaultPasskey(
  check: VaultPasskeyCheck,
  passkey: { readonly id: string } | undefined,
  errors: VaultPasskeyErrors,
): Promise<void> {
  if (store.passkeyRows.findFirst((query) => query.where({ revokedAt: null })) === undefined) {
    throw errors.NO_PASSKEY();
  }

  if (passkey === undefined) {
    if (isMockPasskeyWindowOpen(check.kind)) {
      return;
    }

    throw errors.PASSKEY_REQUIRED();
  }

  await store.passkeyChecks.create({
    challenge: check.kind,
    choice: 'approve',
    credentialID: passkey.id,
    proposalID: `${check.kind}:${check.target}`,
  });
}
