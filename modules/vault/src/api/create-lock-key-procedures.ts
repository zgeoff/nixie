import type { APIContext } from '@heynixie/api';
import {
  apiImplementer,
  checkAdminPasskey,
  makeAdminGuard,
  readPendingBinding,
  requireCaller,
  throwAdminRefusal,
} from '@heynixie/api';
// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { ORPCError } from '@orpc/server';
import invariant from 'tiny-invariant';
import type { VaultService } from '../vault-service';
import { buildLockBinding } from './build-lock-binding';

// The procedures on the vault's lock key pair. Each takes a fresh tap on a challenge of its own op,
// which no passkey window covers, and stores a wrapped value only for the lock key pair that the
// challenge returned. The server never sees what a wrapped value holds.
export function createLockKeyProcedures(context: APIContext, service: VaultService) {
  const vault = apiImplementer.vault;

  return {
    setUpPasskey: vault.setUpPasskey.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const input = options.input;
      const lock = buildLockBinding(readPendingBinding(context, caller, input.passkey), 'set_up');

      const refusal = await checkAdminPasskey(context, {
        caller,
        assertion: input.passkey,
        binding: lock.binding,
      });

      if (refusal !== null) {
        throwAdminRefusal(refusal, options.errors);
      }

      invariant(lock.bound !== null, 'a verified setup tap answered a setup challenge');

      const result = await service.setUpPasskey({
        credentialID: input.passkey.id,
        copy: input.copy,
        ...(input.publicKey === undefined || input.recoveryCopy === undefined
          ? {}
          : { first: { publicKey: input.publicKey, recoveryCopy: input.recoveryCopy } }),
        boundLockKey: lock.bound.lockKey,
        guard: makeAdminGuard(context, caller),
      });

      if (result.kind === 'set_up') {
        return {};
      }

      if (result.kind === 'bad_public_key') {
        throw new ORPCError('BAD_REQUEST', {
          message: 'The public key is not an RSA-OAEP key of 3072 bits',
        });
      }

      throw {
        lock_key_exists: options.errors.LOCK_KEY_EXISTS,
        no_lock_key: options.errors.NO_LOCK_KEY,
        last_copy: options.errors.LAST_COPY,
        refused: options.errors.UNAUTHORIZED,
      }[result.kind]();
    }),

    replaceRecoveryCode: vault.replaceRecoveryCode.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const input = options.input;

      const lock = buildLockBinding(
        readPendingBinding(context, caller, input.passkey),
        'recovery_code',
      );

      const refusal = await checkAdminPasskey(context, {
        caller,
        assertion: input.passkey,
        binding: lock.binding,
      });

      if (refusal !== null) {
        throwAdminRefusal(refusal, options.errors);
      }

      invariant(lock.bound !== null, 'a verified recovery tap answered a recovery challenge');

      const result = await service.replaceRecoveryCopy({
        credentialID: input.passkey.id,
        recoveryCopy: input.recoveryCopy,
        boundLockKey: lock.bound.lockKey,
        boundRecoveryKeyID: lock.bound.recoveryKeyID,
        guard: makeAdminGuard(context, caller),
      });

      if (result.kind === 'replaced') {
        return {};
      }

      throw {
        lock_key_exists: options.errors.LOCK_KEY_EXISTS,
        no_lock_key: options.errors.NO_LOCK_KEY,
        no_copy: options.errors.NO_COPY,
        refused: options.errors.UNAUTHORIZED,
      }[result.kind]();
    }),
  };
}
