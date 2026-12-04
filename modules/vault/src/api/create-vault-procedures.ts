// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { APIContext, ChallengeFor } from '@heynixie/api';
import {
  apiImplementer,
  checkAdminPasskey,
  makeAdminGuard,
  requireCaller,
  throwAdminRefusal,
} from '@heynixie/api';
import type { VaultService } from '../vault-service';

// The vault procedures of a nixie that has the vault section. Each change asks for a passkey tap
// bound to its exact request, and a reveal asks for a fresh tap of its own.
export function createVaultProcedures(context: APIContext, service: VaultService) {
  const vault = apiImplementer.vault;

  const bindWrite = async (
    request: Parameters<VaultService['bind']>[0],
  ): Promise<ChallengeFor> => ({
    kind: 'vault_write',
    op: request.op,
    digest: await service.bind(request),
  });

  return {
    add: vault.add.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const { passkey, ...fields } = options.input;

      if (fields.kind === 'card') {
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

      const result = await service.addEntry({
        label: fields.label,
        origins: fields.origins,
        username: fields.username,
        password: fields.secret.password,
        group: fields.group,
        isAssistantOwned: fields.isAssistantOwned,
        guard: makeAdminGuard(context, caller),
      });

      if (result.kind === 'refused') {
        throw options.errors.UNAUTHORIZED();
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

      const { passkey, ...fields } = options.input;

      const refusal = await checkAdminPasskey(context, {
        caller,
        assertion: passkey,
        binding: await bindWrite({ op: 'update', fields }),
      });

      if (refusal !== null) {
        throwAdminRefusal(refusal, options.errors);
      }

      const result = await service.updateEntry({
        account: fields.account,
        group: fields.group,
        password: fields.secret?.password,
        guard: makeAdminGuard(context, caller),
      });

      if (result.kind === 'refused') {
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

      return {};
    }),

    forget: vault.forget.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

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

      return {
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
        })),
      };
    }),

    reveal: vault.reveal.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const refusal = await checkAdminPasskey(context, {
        caller,
        assertion: options.input.passkey,
        binding: { kind: 'locked_answer', account: options.input.account, op: 'reveal' },
      });

      if (refusal !== null) {
        throwAdminRefusal(refusal, options.errors);
      }

      const result = await service.revealEntry({
        account: options.input.account,
        device: caller.identityID,
      });

      if (result.kind === 'not_found') {
        throw options.errors.ACCOUNT_NOT_FOUND();
      }

      return { password: result.password };
    }),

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
