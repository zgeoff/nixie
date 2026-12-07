import type { APIContext, ChallengeFor } from '@heynixie/api';
import {
  apiImplementer,
  checkAdminPasskey,
  makeAdminGuard,
  readForgetBackupState,
  requireCaller,
  throwAdminRefusal,
} from '@heynixie/api';
// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { removedSecretText } from '@heynixie/credentials';
import { cardSecretSchema } from '../card/card-secret-schema';
import type { VaultService } from '../vault-service';
import { checkOpeningPasskey } from './check-opening-passkey';
import { checkUpdatePasskey } from './check-update-passkey';
import { createLockKeyProcedures } from './create-lock-key-procedures';
import { formatMonthlyBudget } from './format-monthly-budget';
import { makeCardOffRefusal } from './make-card-off-refusal';
import { readKeyAnswer } from './read-key-answer';
import { readPRFAnswer } from './read-prf-answer';

// The vault procedures of a nixie that has the vault section. Each change asks for a passkey tap
// bound to its exact request, and a reveal asks for a fresh tap of its own. A call that opens a
// locked entry checks that tap and its binding first, and only then the key field.
export function createVaultProcedures(context: APIContext, service: VaultService) {
  const vault = apiImplementer.vault;

  const bindWrite = async (
    request: Parameters<VaultService['bind']>[0],
  ): Promise<ChallengeFor> => ({
    kind: 'vault_write',
    op: request.op,
    digest: await service.bind(request),
  });

  const refuseCardWhileOff = makeCardOffRefusal(service);

  return {
    add: vault.add.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const { passkey, ...fields } = options.input;

      if (fields.kind === 'card' && !service.isCardsOn()) {
        throw options.errors.WALLET_OFF();
      }

      const refusal = await checkAdminPasskey(context, {
        caller,
        assertion: passkey,
        binding: await bindWrite({ op: 'add', fields }),
      });

      if (refusal !== null) {
        throwAdminRefusal(refusal, options.errors);
      }

      const guard = makeAdminGuard(context, caller);

      const result =
        fields.kind === 'card'
          ? await service.addCard({
              label: fields.label,
              currency: fields.currency ?? null,
              secret: fields.secret,
              frameOrigins: fields.frameOrigins ?? [],
              group: fields.group,
              monthlyBudget: fields.monthlyBudget,
              guard,
            })
          : await service.addEntry({
              label: fields.label,
              origins: fields.origins,
              username: fields.username,
              password: fields.secret.password,
              group: fields.group,
              isAssistantOwned: fields.isAssistantOwned,
              guard,
            });

      if (result.kind === 'refused') {
        throw options.errors.UNAUTHORIZED();
      }

      if (result.kind === 'wallet_off') {
        throw options.errors.WALLET_OFF();
      }

      if (result.kind === 'bad_budget') {
        throw options.errors.BAD_BUDGET();
      }

      if (result.kind === 'unknown_group') {
        throw options.errors.UNKNOWN_GROUP();
      }

      return { account: result.account };
    }),

    update: vault.update.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const { passkey, prf, entryKey, ...fields } = options.input;

      // a new secret on a locked entry needs what opens the entry's key, from a fresh tap
      const entry = await service.readEntryFacts(fields.account);

      if (entry?.kind === 'card' && !service.isCardsOn()) {
        throw options.errors.FEATURE_OFF({ data: { feature: 'wallet' } });
      }

      const isLockedSecret = entry?.isLocked === true && fields.secret !== undefined;

      // the key fields count only beside the assertion of a tap that was bound to this locked entry
      const keyAnswer = isLockedSecret ? readKeyAnswer(passkey, { prf, entryKey }) : undefined;

      const refusedState = await checkUpdatePasskey(
        { context, service },
        { caller, assertion: passkey, fields, keyAnswer, isLockedSecret },
        options.errors,
      );

      const result =
        refusedState === null
          ? await service.updateEntry({
              account: fields.account,
              group: fields.group,
              password: fields.secret?.password,
              ...(fields.monthlyBudget === undefined
                ? {}
                : { monthlyBudget: fields.monthlyBudget }),
              ...(keyAnswer === undefined ? {} : { keyAnswer }),
              guard: makeAdminGuard(context, caller),
            })
          : { kind: refusedState };

      if (result.kind === 'refused' || result.kind === 'changed') {
        throw options.errors.UNAUTHORIZED();
      }

      if (result.kind === 'not_found') {
        throw options.errors.ACCOUNT_NOT_FOUND();
      }

      if (result.kind === 'forgotten') {
        throw options.errors.ACCOUNT_FORGOTTEN();
      }

      if (result.kind === 'unknown_group') {
        throw options.errors.UNKNOWN_GROUP();
      }

      if (result.kind === 'wrong_kind') {
        throw options.errors.WRONG_KIND();
      }

      if (result.kind === 'bad_budget') {
        throw options.errors.BAD_BUDGET();
      }

      if (result.kind === 'wallet_off') {
        throw options.errors.FEATURE_OFF({ data: { feature: 'wallet' } });
      }

      if (result.kind === 'no_prf') {
        throw options.errors.NO_PRF();
      }

      if (result.kind === 'prf_mismatch') {
        throw options.errors.PRF_MISMATCH();
      }

      if (result.kind === 'key_mismatch') {
        throw options.errors.KEY_MISMATCH();
      }

      if (result.kind === 'no_copy' || result.kind === 'bad_prf') {
        throw options.errors.NO_COPY();
      }

      return {};
    }),

    forget: vault.forget.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      await refuseCardWhileOff(options.input.account, options.errors.FEATURE_OFF);

      const refusal = await checkAdminPasskey(context, {
        caller,
        assertion: options.input.passkey,
        binding: await bindWrite({ op: 'forget', account: options.input.account }),
      });

      if (refusal !== null) {
        throwAdminRefusal(refusal, options.errors);
      }

      const result = await service.forgetEntry(
        options.input.account,
        makeAdminGuard(context, caller),
      );

      if (result.kind === 'forgotten') {
        return { erasure: result.erasure };
      }

      if (result.kind === 'not_found') {
        throw options.errors.ACCOUNT_NOT_FOUND();
      }

      throw options.errors.UNAUTHORIZED();
    }),

    list: vault.list.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const entries = await service.readEntries();
      const budgets = await service.readMonthlyBudgets();
      const destroyed = await service.readLastDestroyedSequence();

      return {
        backup: destroyed === null ? null : await readBackup(context, destroyed),
        entries: entries.map((entry) => ({
          account: entry.account,
          kind: entry.kind,
          label: entry.label,
          group: entry.group,
          isLocked: entry.isLocked,
          isAssistantOwned: entry.isAssistantOwned,
          origins: [...entry.origins],
          username: entry.username,
          state: entry.state,
          currency: entry.currency,
          frameOrigins: [...entry.frameOrigins],
          monthlyBudget: formatMonthlyBudget(entry, budgets),
        })),
      };
    }),

    reveal: vault.reveal.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const passkey = options.input.passkey;

      await refuseCardWhileOff(options.input.account, options.errors.FEATURE_OFF);

      const account = options.input.account;
      const keyAnswer = readKeyAnswer(passkey, options.input);
      const binding = { kind: 'locked_answer', account, op: 'reveal' } as const;

      const refusedState = await checkOpeningPasskey(
        { context, service },
        { caller, assertion: passkey, binding, account, keyAnswer, refusedStates: ['not_found'] },
        options.errors,
      );

      const result =
        refusedState === null
          ? await service.revealEntry({
              account: options.input.account,
              device: caller.identityID,
              ...(keyAnswer === undefined ? {} : { keyAnswer }),
            })
          : { kind: refusedState };

      if (result.kind === 'not_found') {
        throw options.errors.ACCOUNT_NOT_FOUND();
      }

      if (result.kind === 'no_prf') {
        throw options.errors.NO_PRF();
      }

      if (result.kind === 'prf_mismatch') {
        throw options.errors.PRF_MISMATCH();
      }

      if (result.kind === 'key_mismatch') {
        throw options.errors.KEY_MISMATCH();
      }

      if (result.kind === 'no_copy' || result.kind === 'bad_prf') {
        throw options.errors.NO_COPY();
      }

      // a forgotten card reveals the removed text, which holds no card to parse
      return result.entryKind === 'card' && result.password !== removedSecretText
        ? cardSecretSchema.parse(JSON.parse(result.password))
        : { password: result.password };
    }),

    lock: vault.lock.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const input = options.input;

      await refuseCardWhileOff(input.account, options.errors.FEATURE_OFF);

      const refusal = await checkAdminPasskey(context, {
        caller,
        assertion: input.passkey,
        binding: { kind: 'locked_answer', account: input.account, op: 'lock' },
      });

      if (refusal !== null) {
        throwAdminRefusal(refusal, options.errors);
      }

      const read = readPRFAnswer(input.passkey, input.prf);

      if (read.kind === 'no_prf') {
        throw options.errors.NO_PRF();
      }

      if (read.kind === 'mismatch') {
        throw options.errors.PRF_MISMATCH();
      }

      const result = await service.lockEntry({
        account: input.account,
        prf: read.answer,
        guard: makeAdminGuard(context, caller),
      });

      if (result.kind === 'locked') {
        return { backup: await readBackup(context, result.destroyedSequence) };
      }

      if (result.kind === 'not_found') {
        throw options.errors.ACCOUNT_NOT_FOUND();
      }

      if (result.kind === 'forgotten') {
        throw options.errors.ACCOUNT_FORGOTTEN();
      }

      if (result.kind === 'already_locked') {
        throw options.errors.ALREADY_LOCKED();
      }

      if (result.kind === 'bad_prf') {
        throw options.errors.NO_PRF();
      }

      throw options.errors.UNAUTHORIZED();
    }),

    unlock: vault.unlock.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const account = options.input.account;
      const assertion = options.input.passkey;

      await refuseCardWhileOff(account, options.errors.FEATURE_OFF);

      const keyAnswer = readKeyAnswer(assertion, options.input);
      const binding = { kind: 'locked_answer', account, op: 'unlock' } as const;
      const refusedStates = ['not_found', 'forgotten', 'not_locked'] as const;

      const refusedState = await checkOpeningPasskey(
        { context, service },
        { caller, assertion, binding, account, keyAnswer, refusedStates },
        options.errors,
      );

      const guard = makeAdminGuard(context, caller);

      const result =
        refusedState === null
          ? await service.unlockEntry({ account, keyAnswer, guard })
          : { kind: refusedState };

      if (result.kind === 'unlocked') {
        return { backup: await readBackup(context, result.destroyedSequence) };
      }

      if (result.kind === 'not_found') {
        throw options.errors.ACCOUNT_NOT_FOUND();
      }

      if (result.kind === 'forgotten') {
        throw options.errors.ACCOUNT_FORGOTTEN();
      }

      if (result.kind === 'not_locked') {
        throw options.errors.NOT_LOCKED();
      }

      if (result.kind === 'no_prf') {
        throw options.errors.NO_PRF();
      }

      if (result.kind === 'prf_mismatch') {
        throw options.errors.PRF_MISMATCH();
      }

      if (result.kind === 'key_mismatch') {
        throw options.errors.KEY_MISMATCH();
      }

      if (result.kind === 'no_copy' || result.kind === 'bad_prf') {
        throw options.errors.NO_COPY();
      }

      throw options.errors.UNAUTHORIZED();
    }),

    addLockPasskey: vault.addLockPasskey.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const input = options.input;
      const binding = { kind: 'locked_answer', account: input.account, op: 'add_passkey' } as const;

      await refuseCardWhileOff(input.account, options.errors.FEATURE_OFF);

      const holderRefusal = await checkAdminPasskey(context, {
        caller,
        assertion: input.passkey,
        binding,
      });

      if (holderRefusal !== null) {
        throwAdminRefusal(holderRefusal, options.errors);
      }

      const addedRefusal = await checkAdminPasskey(context, {
        caller,
        assertion: input.newPasskey,
        binding,
      });

      if (addedRefusal !== null) {
        throwAdminRefusal(addedRefusal, options.errors);
      }

      const holder = readPRFAnswer(input.passkey, input.prf);
      const added = readPRFAnswer(input.newPasskey, input.newPRF);

      if (holder.kind === 'no_prf' || added.kind === 'no_prf') {
        throw options.errors.NO_PRF();
      }

      if (holder.kind === 'mismatch' || added.kind === 'mismatch') {
        throw options.errors.PRF_MISMATCH();
      }

      const result = await service.addLockPasskey({
        account: input.account,
        holder: holder.answer,
        added: added.answer,
        guard: makeAdminGuard(context, caller),
      });

      if (result.kind === 'added') {
        return {};
      }

      if (result.kind === 'not_found') {
        throw options.errors.ACCOUNT_NOT_FOUND();
      }

      if (result.kind === 'forgotten') {
        throw options.errors.ACCOUNT_FORGOTTEN();
      }

      if (result.kind === 'not_locked') {
        throw options.errors.NOT_LOCKED();
      }

      if (result.kind === 'already_copy') {
        throw options.errors.ALREADY_COPY();
      }

      if (result.kind === 'no_copy' || result.kind === 'bad_prf') {
        throw options.errors.NO_COPY();
      }

      throw options.errors.UNAUTHORIZED();
    }),

    ...createLockKeyProcedures(context, service),

    groups: {
      list: vault.groups.list.handler(async (options) => {
        await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

        return { groups: [...(await service.readGroups())] };
      }),

      add: vault.groups.add.handler(async (options) => {
        const caller = await requireCaller(
          context,
          options.context.sessionToken,
          options.errors.UNAUTHORIZED,
        );

        const refusal = await checkAdminPasskey(context, {
          caller,
          assertion: options.input.passkey,
          binding: await bindWrite({ op: 'group_add', name: options.input.name }),
        });

        if (refusal !== null) {
          throwAdminRefusal(refusal, options.errors);
        }

        const result = await service.addGroup({
          name: options.input.name,
          guard: makeAdminGuard(context, caller),
        });

        if (result.kind === 'added') {
          return { shortID: result.shortID };
        }

        throw result.kind === 'exists'
          ? options.errors.GROUP_EXISTS()
          : options.errors.UNAUTHORIZED();
      }),

      remove: vault.groups.remove.handler(async (options) => {
        const caller = await requireCaller(
          context,
          options.context.sessionToken,
          options.errors.UNAUTHORIZED,
        );

        const refusal = await checkAdminPasskey(context, {
          caller,
          assertion: options.input.passkey,
          binding: await bindWrite({ op: 'group_remove', name: options.input.name }),
        });

        if (refusal !== null) {
          throwAdminRefusal(refusal, options.errors);
        }

        const result = await service.removeGroup({
          name: options.input.name,
          guard: makeAdminGuard(context, caller),
        });

        if (result.kind === 'removed') {
          return {};
        }

        if (result.kind === 'unknown_group') {
          throw options.errors.UNKNOWN_GROUP();
        }

        if (result.kind === 'not_empty') {
          throw options.errors.GROUP_NOT_EMPTY();
        }

        if (result.kind === 'is_default') {
          throw options.errors.GROUP_IS_DEFAULT();
        }

        throw options.errors.UNAUTHORIZED();
      }),

      setDefault: vault.groups.setDefault.handler(async (options) => {
        const caller = await requireCaller(
          context,
          options.context.sessionToken,
          options.errors.UNAUTHORIZED,
        );

        const refusal = await checkAdminPasskey(context, {
          caller,
          assertion: options.input.passkey,
          binding: await bindWrite({ op: 'group_set_default', name: options.input.name }),
        });

        if (refusal !== null) {
          throwAdminRefusal(refusal, options.errors);
        }

        const result = await service.setDefaultGroup({
          name: options.input.name,
          guard: makeAdminGuard(context, caller),
        });

        if (result.kind === 'set') {
          return {};
        }

        throw result.kind === 'unknown_group'
          ? options.errors.UNKNOWN_GROUP()
          : options.errors.UNAUTHORIZED();
      }),
    },
  };
}

// The backup state of the keys that a lock or an unlock destroyed, read from the record that
// followed their removal
function readBackup(context: APIContext, sequence: number) {
  return readForgetBackupState(context, { stage: 'forgotten', sequence }).catch(
    () => ({ state: 'unknown' }) as const,
  );
}
