// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { z } from 'zod';
import { checkMockVaultPasskey } from './check-mock-vault-passkey';
import { mockImplementer } from './mock-implementer';
import { mockVaultSalt } from './mock-vault-salt';
import { pickMockKeyRefusal } from './pick-mock-key-refusal';
import { requireMockSession } from './require-mock-session';
import { store } from './store';
import { vaultStore } from './vault-store';

const vault = mockImplementer.vault;
const removedText = '[secret removed]';
const cardSecretSchema = z.object({ number: z.string(), expiry: z.string(), code: z.string() });

export const mockVaultProcedures = {
  add: vault.add.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;

    await checkMockVaultPasskey(
      { kind: 'vault_write', target: 'add' },
      input.passkey,
      options.errors,
    );

    const group =
      input.group === undefined
        ? vaultStore.groups.findFirst((query) => query.where({ isDefault: true }))
        : findGroupByName(input.group);

    if (group === undefined) {
      throw options.errors.UNKNOWN_GROUP();
    }

    const account = buildAccount();

    if (input.kind === 'card') {
      await vaultStore.entries.create({
        account,
        kind: 'card',
        label: input.label,
        group: group.name,
        origins: [],
        password: JSON.stringify(input.secret),
      });

      return { account };
    }

    await vaultStore.entries.create({
      account,
      label: input.label,
      group: group.name,
      isAssistantOwned: input.isAssistantOwned,
      origins: input.origins,
      username: input.username,
      password: input.secret.password,
    });

    return { account, ...buildGuardedFields(input.secret.password) };
  }),

  update: vault.update.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;

    await checkMockVaultPasskey(
      { kind: 'vault_write', target: `update:${input.account}` },
      input.passkey,
      options.errors,
    );

    const entry = findEntry(input.account);

    if (entry === undefined) {
      throw options.errors.ACCOUNT_NOT_FOUND();
    }

    if (entry.state === 'forgotten') {
      throw options.errors.ACCOUNT_FORGOTTEN();
    }

    if (input.group !== undefined && findGroupByName(input.group) === undefined) {
      throw options.errors.UNKNOWN_GROUP();
    }

    if (entry.kind === 'card' && input.secret !== undefined) {
      throw options.errors.WRONG_KIND();
    }

    if (entry.isLocked && input.secret !== undefined) {
      throwKeyRefusal(pickMockKeyRefusal(entry, input), options.errors);
    }

    await vaultStore.entries.update(entry, {
      data: (draft) => {
        draft.group = input.group ?? draft.group;
        draft.password = input.secret?.password ?? draft.password;
      },
    });

    return input.secret === undefined ? {} : buildGuardedFields(input.secret.password);
  }),

  forget: vault.forget.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;
    const entry = findEntry(input.account);

    // a forget of a locked entry takes a tap of its own, which no window covers
    await checkMockVaultPasskey(
      {
        kind: entry?.isLocked === true ? 'locked_answer' : 'vault_write',
        target: `forget:${input.account}`,
      },
      input.passkey,
      options.errors,
    );

    if (entry === undefined || entry.state === 'forgotten') {
      throw options.errors.ACCOUNT_NOT_FOUND();
    }

    await vaultStore.entries.update(entry, {
      data: (draft) => {
        draft.state = 'forgotten';
        draft.password = removedText;
        draft.label = '';
      },
    });

    return { erasure: 'done' as const };
  }),

  list: vault.list.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const [backup] = vaultStore.backups.all();

    return {
      backup: pickBackup(backup?.state),
      entries: vaultStore.entries.all().map((entry) => ({
        account: entry.account,
        kind: entry.kind,
        label: entry.state === 'forgotten' ? null : entry.label,
        group: entry.group,
        isLocked: entry.isLocked,
        isAssistantOwned: entry.isAssistantOwned,
        origins: entry.origins,
        username: entry.username,
        state: entry.state,
      })),
    };
  }),

  reveal: vault.reveal.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;

    await checkMockVaultPasskey(
      { kind: 'locked_answer', target: input.account },
      input.passkey,
      options.errors,
    );

    const entry = findEntry(input.account);

    if (entry === undefined) {
      throw options.errors.ACCOUNT_NOT_FOUND();
    }

    if (entry.isLocked) {
      throwKeyRefusal(pickMockKeyRefusal(entry, input), options.errors);
    }

    if (entry.kind === 'card' && entry.state !== 'forgotten') {
      return cardSecretSchema.parse(JSON.parse(entry.password));
    }

    return { password: entry.state === 'forgotten' ? removedText : entry.password };
  }),

  lock: vault.lock.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const entry = findEntry(options.input.account);

    if (entry === undefined) {
      throw options.errors.ACCOUNT_NOT_FOUND();
    }

    if (entry.isLocked) {
      throw options.errors.ALREADY_LOCKED();
    }

    const lockKey = vaultStore.lockKeys.all().at(0);

    // a lock takes no passkey: it seals a new entry key to the lock public key, as the server does
    if (lockKey === undefined || vaultStore.lockCopies.all().length === 0) {
      throw options.errors.NO_LOCK_KEY();
    }

    const sealed = await sealMockEntryKey(lockKey.publicKey);

    await vaultStore.entries.update(entry, {
      data: (draft) => {
        draft.isLocked = true;
        draft.sealedEntryKey = sealed.sealedEntryKey;
        draft.entryKey = sealed.entryKey;
      },
    });

    vaultStore.backups.clear();

    await vaultStore.backups.create({ state: 'pending' });

    return { backup: { state: 'pending' as const } };
  }),

  unlock: vault.unlock.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;

    await checkMockVaultPasskey(
      { kind: 'locked_answer', target: input.account },
      input.passkey,
      options.errors,
    );

    const entry = findEntry(input.account);

    if (entry === undefined) {
      throw options.errors.ACCOUNT_NOT_FOUND();
    }

    if (!entry.isLocked) {
      throw options.errors.NOT_LOCKED();
    }

    throwKeyRefusal(pickMockKeyRefusal(entry, input), options.errors);

    await vaultStore.entries.update(entry, {
      data: (draft) => {
        draft.isLocked = false;
        draft.sealedEntryKey = null;
        draft.entryKey = null;
      },
    });

    vaultStore.backups.clear();

    await vaultStore.backups.create({ state: 'pending' });

    return { backup: { state: 'pending' as const } };
  }),

  // The mock stores the copy that the web client wrapped and never opens it, as the server does
  setUpPasskey: vault.setUpPasskey.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;
    const credentialID = input.passkey.id;

    const row = store.passkeyRows.findFirst((query) =>
      query.where({ credentialID, revokedAt: null }),
    );

    if (row === undefined) {
      throw options.errors.NO_PASSKEY();
    }

    const hasLockKey = vaultStore.lockKeys.all().length > 0;

    // a public key comes only with the call that makes the vault's first lock key pair
    if (hasLockKey === (input.publicKey !== undefined)) {
      throw hasLockKey ? options.errors.LOCK_KEY_EXISTS() : options.errors.NO_LOCK_KEY();
    }

    if (input.publicKey !== undefined && input.recoveryCopy !== undefined) {
      await vaultStore.lockKeys.create({
        publicKey: input.publicKey,
        salt: mockVaultSalt,
        recoveryCopy: input.recoveryCopy,
      });
    }

    vaultStore.lockCopies.delete((query) => query.where({ credentialID }));

    await vaultStore.lockCopies.create({ credentialID, wrapped: options.input.copy });

    await store.passkeyRows.update(row, {
      data: (draft) => {
        draft.hasLockCopy = true;
      },
    });

    return {};
  }),

  replaceRecoveryCode: vault.replaceRecoveryCode.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const row = store.passkeyRows.findFirst((query) =>
      query.where({ credentialID: options.input.passkey.id, revokedAt: null }),
    );

    if (row === undefined) {
      throw options.errors.NO_PASSKEY();
    }

    if (!row.hasLockCopy) {
      throw options.errors.NO_COPY();
    }

    const lockKey = vaultStore.lockKeys.all().at(0);

    if (lockKey === undefined) {
      throw options.errors.NO_LOCK_KEY();
    }

    await vaultStore.lockKeys.update(lockKey, {
      data: (draft) => {
        draft.recoveryCopy = options.input.recoveryCopy;
      },
    });

    return {};
  }),

  groups: {
    list: vault.groups.list.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      return {
        groups: vaultStore.groups.all().map((group) => ({
          shortID: group.shortID,
          name: group.name,
          isDefault: group.isDefault,
          entries: vaultStore.entries.findMany((query) => query.where({ group: group.name }))
            .length,
        })),
      };
    }),

    add: vault.groups.add.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const input = options.input;

      await checkMockVaultPasskey(
        { kind: 'vault_write', target: `group_add:${input.name}` },
        input.passkey,
        options.errors,
      );

      if (findGroupByName(input.name) !== undefined) {
        throw options.errors.GROUP_EXISTS();
      }

      const shortID = crypto.randomUUID();

      await vaultStore.groups.create({ shortID, name: input.name });

      return { shortID };
    }),

    remove: vault.groups.remove.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const input = options.input;

      await checkMockVaultPasskey(
        { kind: 'vault_write', target: `group_remove:${input.name}` },
        input.passkey,
        options.errors,
      );

      const group = findGroupByName(input.name);

      if (group === undefined) {
        throw options.errors.UNKNOWN_GROUP();
      }

      if (group.isDefault) {
        throw options.errors.GROUP_IS_DEFAULT();
      }

      if (
        vaultStore.entries.findFirst((query) => query.where({ group: group.name })) !== undefined
      ) {
        throw options.errors.GROUP_NOT_EMPTY();
      }

      vaultStore.groups.delete(group);

      return {};
    }),

    setDefault: vault.groups.setDefault.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const input = options.input;

      await checkMockVaultPasskey(
        { kind: 'vault_write', target: `group_set_default:${input.name}` },
        input.passkey,
        options.errors,
      );

      const group = findGroupByName(input.name);

      if (group === undefined) {
        throw options.errors.UNKNOWN_GROUP();
      }

      for (const other of vaultStore.groups.all()) {
        await vaultStore.groups.update(other, {
          data: (draft) => {
            draft.isDefault = draft.shortID === group.shortID;
          },
        });
      }

      return {};
    }),
  },
};

function findGroupByName(name: string) {
  return vaultStore.groups.findFirst((query) => query.where({ name }));
}

function buildAccount(): string {
  return crypto.randomUUID().replaceAll('-', '').slice(0, 10);
}

// the length under which the server's default setting leaves a password unredacted
const redactMinChars = 8;

function buildGuardedFields(password: string) {
  return password.length >= redactMinChars
    ? { isGuarded: true }
    : {
        isGuarded: false,
        warning: `its password is shorter than ${redactMinChars} characters, so nixie can't redact it`,
      };
}

function findEntry(account: string) {
  return vaultStore.entries.findFirst((query) => query.where({ account }));
}

interface KeyErrors {
  readonly KEY_MISMATCH: () => Error;
  readonly NO_PRF: () => Error;
}

function throwKeyRefusal(refusal: 'KEY_MISMATCH' | 'NO_PRF' | null, errors: KeyErrors): void {
  if (refusal !== null) {
    throw errors[refusal]();
  }
}

function pickBackup(state: 'pending' | 'complete' | undefined) {
  if (state === undefined) {
    return null;
  }

  return state === 'pending' ? { state: 'pending' as const } : { state: 'complete' as const };
}

// A new entry key, in the clear for the mock's own check and sealed to the lock public key under
// RSA-OAEP with SHA-256, each as base64url
async function sealMockEntryKey(publicKey: string) {
  const sealer = await crypto.subtle.importKey(
    'spki',
    Uint8Array.fromBase64(publicKey, { alphabet: 'base64url' }),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  );

  const entryKey = crypto.getRandomValues(new Uint8Array(32));

  const sealed = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, sealer, entryKey);

  return {
    entryKey: entryKey.toBase64({ alphabet: 'base64url', omitPadding: true }),
    sealedEntryKey: new Uint8Array(sealed).toBase64({ alphabet: 'base64url', omitPadding: true }),
  };
}
