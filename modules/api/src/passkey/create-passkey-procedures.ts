// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import invariant from 'tiny-invariant';
import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { refuseFeature } from '../utils/require-feature';
import { bindChallenge } from './bind-challenge';
import { bindLockChallenge } from './bind-lock-challenge';
import { createPasskeyChallenge } from './create-passkey-challenge';
import { createRegistrationOptions } from './create-registration-options';
import { findPasskeyWindow } from './find-passkey-window';
import { readAllPasskeys } from './read-all-passkeys';
import { readEntryChallenge } from './read-entry-challenge';
import { readLivePasskeys } from './read-live-passkeys';
import { readRegisterLock } from './read-register-lock';
import { writePasskeyRevocation } from './write-passkey-revocation';
import { writeRegistration } from './write-registration';

export function createPasskeyProcedures(context: APIContext) {
  const passkeys = apiImplementer.passkeys;

  return {
    challenge: passkeys.challenge.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const binding = await bindChallenge(context, options.input.for);

      if (binding === null) {
        refuseFeature('vault', options.errors.FEATURE_OFF);
      }

      if (
        binding.kind === 'locked_answer' &&
        (binding.op === 'set_up' || binding.op === 'recovery_code')
      ) {
        const reader = context.readVaultLock?.() ?? null;

        if (reader === null) {
          refuseFeature('vault', options.errors.FEATURE_OFF);
        }

        // no passkey could answer, so the vault makes no salt for the challenge
        const live = await readLivePasskeys(context.log.writer.db);

        if (live.length === 0) {
          throw options.errors.NO_PASSKEY();
        }

        await reader.writeVaultSalt();

        const lockChallenge = await reader.readLockChallenge();

        invariant(lockChallenge !== null, 'the vault salt is written before the lock is read');

        const bound = bindLockChallenge(binding, lockChallenge);

        const lockIssued = await createPasskeyChallenge(context, {
          caller,
          binding: bound.binding,
        });

        if (lockIssued === null) {
          throw options.errors.NO_PASSKEY();
        }

        return {
          options: { ...lockIssued, allowCredentials: [] },
          prfSalt: bound.prfSalt,
          lock: { ...bound.lock, copies: [...bound.lock.copies] },
        };
      }

      // the tap that allows a new passkey also opens the lock private key, for the new passkey's copy
      const registerLock = binding.kind === 'register' ? await readRegisterLock(context) : null;

      const issued = await createPasskeyChallenge(context, {
        caller,
        binding:
          registerLock === null ? binding : { kind: 'register', lockKey: registerLock.lockKey },
      });

      if (issued === null) {
        throw options.errors.NO_PASSKEY();
      }

      if (registerLock !== null) {
        return {
          options: { ...issued, allowCredentials: [] },
          prfSalt: registerLock.prfSalt,
          lock: { publicKey: registerLock.publicKey, copies: [...registerLock.copies] },
        };
      }

      const entry =
        binding.kind === 'locked_answer' ? await readEntryChallenge(context, binding) : null;

      return {
        options: { ...issued, allowCredentials: [] },
        ...(entry === null ? {} : { prfSalt: entry.prfSalt }),
        ...(entry === null || entry.lock === null
          ? {}
          : { lock: { ...entry.lock, copies: [...entry.lock.copies] } }),
      };
    }),

    window: passkeys.window.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const live = await readLivePasskeys(context.log.writer.db);
      const binding = await bindChallenge(context, options.input.for);

      if (binding === null) {
        refuseFeature('vault', options.errors.FEATURE_OFF);
      }

      const passkeyID = findPasskeyWindow(context, {
        identityID: caller.identityID,
        binding,
        livePasskeyIDs: live.map((row) => row.passkey_id),
      });

      return { isOpen: passkeyID !== null };
    }),

    registrationOptions: passkeys.registrationOptions.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const result = await createRegistrationOptions(context, {
        caller,
        origin: options.context.origin,
        code: options.input.code,
        assertion: options.input.passkey,
      });

      if (result.status === 'issued') {
        // the salt never changes, so a read after the options are issued returns the same one
        const prfSalt = await context.readVaultLock?.()?.readLockSalt();

        return {
          options: result.options,
          ...(prfSalt === undefined || prfSalt === null ? {} : { prfSalt }),
        };
      }

      if (result.status === 'failed') {
        throw options.errors.PASSKEY_FAILED({ data: { reason: result.reason } });
      }

      throw {
        origin_unsupported: options.errors.ORIGIN_UNSUPPORTED,
        origin_changed: options.errors.ORIGIN_CHANGED,
        too_many: options.errors.TOO_MANY_PASSKEYS,
        code_required: options.errors.CODE_REQUIRED,
        code_invalid: options.errors.CODE_INVALID,
      }[result.status]();
    }),

    register: passkeys.register.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const result = await writeRegistration(context, caller, {
        input: options.input,
        origin: options.context.origin,
      });

      if (result.status === 'registered') {
        return { passkeyID: result.passkeyID };
      }

      if (result.status === 'failed') {
        throw options.errors.REGISTRATION_FAILED({ data: { reason: result.reason } });
      }

      throw {
        too_many: options.errors.TOO_MANY_PASSKEYS,
        origin_unsupported: options.errors.ORIGIN_UNSUPPORTED,
        reused: options.errors.CLIENT_ACTION_ID_REUSED,
        unauthorized: options.errors.UNAUTHORIZED,
      }[result.status]();
    }),

    list: passkeys.list.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const rows = await readAllPasskeys(context.log.writer.db);
      const held = await context.readLockCopyHolders?.(context.log.writer.db);

      const holders = held ?? new Set<string>();

      return {
        passkeys: rows.map((row) => ({
          passkeyID: row.passkey_id,
          label: row.label,
          synced: row.backup_eligible === 1,
          authorizedBy: row.authorized_by,
          registeredAt: new Date(row.registered_at),
          lastUsedAt: row.last_used_at === null ? null : new Date(row.last_used_at),
          revokedAt: row.revoked_at === null ? null : new Date(row.revoked_at),
          hasLockCopy: holders.has(row.credential_id),
        })),
      };
    }),

    revoke: passkeys.revoke.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const result = await writePasskeyRevocation(context, caller, {
        clientActionID: options.input.clientActionID,
        passkeyID: options.input.passkeyID,
        assertion: options.input.passkey,
      });

      if (result.status === 'revoked') {
        return { revokedAt: new Date(result.revokedAt) };
      }

      if (result.status === 'passkey_required') {
        throw options.errors.PASSKEY_REQUIRED();
      }

      if (result.status === 'needed') {
        throw options.errors.PASSKEY_NEEDED();
      }

      if (result.status === 'failed') {
        throw options.errors.PASSKEY_FAILED({ data: { reason: result.verdict.reason } });
      }

      throw {
        not_found: options.errors.NOT_FOUND,
        reused: options.errors.CLIENT_ACTION_ID_REUSED,
        unauthorized: options.errors.UNAUTHORIZED,
      }[result.status]();
    }),
  };
}
