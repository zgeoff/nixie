// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { isMockPasskeyWindowOpen } from './is-mock-passkey-window-open';
import { mockImplementer } from './mock-implementer';
import { mockVaultSalt } from './mock-vault-salt';
import { mockPasskeyCode } from './passkey-rows';
import { requireMockSession } from './require-mock-session';
import { store } from './store';
import { vaultStore } from './vault-store';

const passkeys = mockImplementer.passkeys;
const rpId = 'localhost';

export const mockPasskeyProcedures = {
  challenge: passkeys.challenge.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    if (readLivePasskeys().length === 0) {
      throw options.errors.NO_PASSKEY();
    }

    return {
      options: {
        challenge: buildMockChallenge(),
        rpId,
        allowCredentials: [],
        userVerification: 'required' as const,
        timeout: 300_000,
      },
      ...(options.input.for.kind === 'locked_answer' ? buildMockLockFields(options.input.for) : {}),
      ...(options.input.for.kind === 'register' ? buildMockRegisterFields() : {}),
    };
  }),

  window: passkeys.window.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    return { isOpen: isMockPasskeyWindowOpen(options.input.for.kind) };
  }),

  registrationOptions: passkeys.registrationOptions.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;

    if (input.code === undefined && input.passkey === undefined) {
      throw options.errors.CODE_REQUIRED();
    }

    if (input.code !== undefined && input.code !== mockPasskeyCode) {
      throw options.errors.CODE_INVALID();
    }

    const lockKey = vaultStore.lockKeys.all().at(0);

    return {
      ...(lockKey === undefined ? {} : { prfSalt: lockKey.salt }),
      options: {
        rp: { id: rpId, name: 'nixie' },
        user: {
          id: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'),
          name: 'nixie',
          displayName: 'nixie',
        },
        challenge: buildMockChallenge(),
        pubKeyCredParams: [{ type: 'public-key' as const, alg: -7 }],
        timeout: 300_000,
        excludeCredentials: readLivePasskeys().map((row) => ({
          id: row.credentialID,
          type: 'public-key' as const,
        })),
        authenticatorSelection: {
          residentKey: 'required' as const,
          requireResidentKey: true,
          userVerification: 'required' as const,
        },
        attestation: 'none' as const,
      },
    };
  }),

  register: passkeys.register.handler(async (options) => {
    const session = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);
    const input = options.input;

    // the mock stores the copy that the web client wrapped and never opens it, as the server does
    const copy = vaultStore.lockKeys.all().length === 0 ? undefined : input.copy;

    const created = await store.passkeyRows.create({
      credentialID: input.response.id,
      label: input.label ?? session.deviceName,
      hasLockCopy: copy !== undefined,
    });

    if (copy !== undefined) {
      await vaultStore.lockCopies.create({ credentialID: input.response.id, wrapped: copy });
    }

    return { passkeyID: created.passkeyID };
  }),

  list: passkeys.list.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    return {
      passkeys: store.passkeyRows
        .findMany(undefined, { orderBy: { registeredAt: 'asc' } })
        .map((row) => ({
          passkeyID: row.passkeyID,
          label: row.label,
          synced: row.isSynced,
          authorizedBy: row.authorizedBy,
          registeredAt: row.registeredAt,
          lastUsedAt: row.lastUsedAt,
          revokedAt: row.revokedAt,
          hasLockCopy: row.hasLockCopy,
        })),
    };
  }),

  revoke: passkeys.revoke.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const row = store.passkeyRows.findFirst((query) =>
      query.where({ passkeyID: options.input.passkeyID }),
    );

    if (row === undefined) {
      throw options.errors.NOT_FOUND();
    }

    const revokedAt = new Date();

    await store.passkeyRows.update(row, {
      data: (draft) => {
        draft.revokedAt = revokedAt;
      },
    });

    return { revokedAt };
  }),
};

function readLivePasskeys() {
  return store.passkeyRows.findMany((query) => query.where({ revokedAt: null }));
}

function buildMockChallenge(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
}

interface LockedBinding {
  readonly op: string;
  readonly account?: string | undefined;
  readonly proposalID?: string | undefined;
  readonly actionID?: string | undefined;
}

const entrySalt = mockVaultSalt;

// What a challenge on a locked check carries beside its options: nothing for a forget, the vault
// salt and the lock copies for a check on the lock key pair or on an entry sealed to the lock
// public key, and an entry's own salt for any other check.
function buildMockLockFields(binding: LockedBinding) {
  if (binding.op === 'forget') {
    return {};
  }

  const lockKey = vaultStore.lockKeys.all().at(0);

  const copies = vaultStore.lockCopies
    .all()
    .map((copy) => ({ credentialID: copy.credentialID, wrapped: copy.wrapped }));

  if (binding.op === 'set_up' || binding.op === 'recovery_code') {
    return {
      prfSalt: lockKey?.salt ?? entrySalt,
      lock: {
        publicKey: lockKey?.publicKey ?? null,
        copies,
        ...(binding.op === 'set_up' ? { recoveryCopy: lockKey?.recoveryCopy ?? null } : {}),
      },
    };
  }

  const check = vaultStore.lockedChecks.findFirst((query) =>
    query.where({ target: binding.proposalID ?? binding.actionID ?? '' }),
  );

  const entry = vaultStore.entries.findFirst((query) =>
    query.where({ account: binding.account ?? check?.account ?? '' }),
  );

  if (lockKey === undefined || entry === undefined || entry.sealedEntryKey === null) {
    return { prfSalt: entrySalt };
  }

  return {
    prfSalt: lockKey.salt,
    lock: { publicKey: lockKey.publicKey, copies, entryKey: entry.sealedEntryKey },
  };
}

// What a register challenge carries beside its options while the vault has a lock key pair: the
// vault salt, the public key and the lock copies
function buildMockRegisterFields() {
  const lockKey = vaultStore.lockKeys.all().at(0);

  if (lockKey === undefined) {
    return {};
  }

  return {
    prfSalt: lockKey.salt,
    lock: {
      publicKey: lockKey.publicKey,
      copies: vaultStore.lockCopies
        .all()
        .map((copy) => ({ credentialID: copy.credentialID, wrapped: copy.wrapped })),
    },
  };
}
