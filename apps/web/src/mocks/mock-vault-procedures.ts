// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { z } from 'zod';
import { checkMockVaultPasskey } from './check-mock-vault-passkey';
import { mockImplementer } from './mock-implementer';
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
        currency: input.currency ?? null,
        frameOrigins: input.frameOrigins ?? [],
        monthlyBudget: input.monthlyBudget ?? '65.00',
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

    return { account };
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

    if (input.monthlyBudget !== undefined && entry.kind !== 'card') {
      throw options.errors.WRONG_KIND();
    }

    if (entry.isLocked && input.secret !== undefined) {
      throwKeyRefusal(pickMockKeyRefusal(entry, input), options.errors);
    }

    await vaultStore.entries.update(entry, {
      data: (draft) => {
        draft.group = input.group ?? draft.group;
        draft.password = input.secret?.password ?? draft.password;
        draft.monthlyBudget = input.monthlyBudget ?? draft.monthlyBudget;
      },
    });

    return {};
  }),

  forget: vault.forget.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;

    await checkMockVaultPasskey(
      { kind: 'vault_write', target: `forget:${input.account}` },
      input.passkey,
      options.errors,
    );

    const entry = findEntry(input.account);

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
        currency: entry.currency,
        frameOrigins: entry.frameOrigins,
        monthlyBudget: entry.monthlyBudget,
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
      throw options.errors.ALREADY_LOCKED();
    }

    if (input.prf === undefined) {
      throw options.errors.NO_PRF();
    }

    await vaultStore.entries.update(entry, {
      data: (draft) => {
        draft.isLocked = true;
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

  addLockPasskey: vault.addLockPasskey.handler(async (options) => {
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

    await vaultStore.entries.update(entry, {
      data: (draft) => {
        draft.copies += 1;
      },
    });

    return {};
  }),

  // The mock stores the copy that the web client wrapped and never opens it, as the server does
  setUpPasskey: vault.setUpPasskey.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const credentialID = options.input.passkey.id;

    const row = store.passkeyRows.findFirst((query) =>
      query.where({ credentialID, revokedAt: null }),
    );

    if (row === undefined) {
      throw options.errors.NO_PASSKEY();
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

  replaceRecoveryCode: vault.replaceRecoveryCode.handler((options) => {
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
