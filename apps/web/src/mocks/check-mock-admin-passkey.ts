// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { isMockPasskeyWindowOpen } from './is-mock-passkey-window-open';
import { store } from './store';

interface AdminPasskeyErrors {
  readonly NO_PASSKEY: () => Error;
  readonly PASSKEY_REQUIRED: () => Error;
}

// The passkey check of a control on the admin page: a live passkey, and an assertion unless the
// window of an earlier tap covers the check.
export async function checkMockAdminPasskey(
  target: string,
  passkey: { readonly id: string } | undefined,
  errors: AdminPasskeyErrors,
): Promise<void> {
  if (store.passkeyRows.findFirst((query) => query.where({ revokedAt: null })) === undefined) {
    throw errors.NO_PASSKEY();
  }

  if (passkey === undefined) {
    if (isMockPasskeyWindowOpen('admin')) {
      return;
    }

    throw errors.PASSKEY_REQUIRED();
  }

  await store.passkeyChecks.create({
    challenge: 'admin',
    choice: 'approve',
    credentialID: passkey.id,
    proposalID: `admin:${target}`,
  });
}
