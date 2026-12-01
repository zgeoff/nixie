// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { readBackupHealth } from '@heynixie/backup';
import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { checkAdminPasskey } from './check-admin-passkey';
import { makeAdminGuard } from './make-admin-guard';
import { readGatewayHealth } from './read-gateway-health';
import { throwAdminRefusal } from './throw-admin-refusal';

export function createAdminProcedures(context: APIContext) {
  const admin = apiImplementer.admin;

  return {
    readHealth: admin.readHealth.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const gateway = await readGatewayHealth(context.gateway);
      const backup = await readBackup(context);

      return { gateway: gateway.gateway, planLogins: gateway.planLogins, backup };
    }),

    readModelKeys: admin.readModelKeys.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const read = await context.modelKeys?.readSlots();

      const slots = read ?? [];

      return {
        keys: slots.map((slot) => ({
          name: slot.name,
          profiles: [...slot.profiles],
          fingerprint: slot.fingerprint,
          updatedAt: slot.updatedAtMs === null ? null : new Date(slot.updatedAtMs),
        })),
      };
    }),

    setModelKey: admin.setModelKey.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const input = options.input;
      const keys = context.modelKeys;

      if (keys === undefined) {
        throw options.errors.NOT_STARTED();
      }

      const refusal = await checkAdminPasskey(context, {
        caller,
        assertion: input.passkey,
        binding: { kind: 'admin', action: 'set_model_key', target: input.name },
      });

      if (refusal !== null) {
        throwAdminRefusal(refusal, options.errors);
      }

      const written = await keys.write(input.name, input.key, makeAdminGuard(context, caller));

      if (written.kind === 'unknown_name') {
        throw options.errors.MODEL_KEY_UNKNOWN();
      }

      if (written.kind === 'refused') {
        throw options.errors.UNAUTHORIZED();
      }

      return { fingerprint: written.fingerprint };
    }),
  };
}

async function readBackup(context: APIContext) {
  if (!context.settings.isBackupEnabled) {
    return { state: 'off' as const };
  }

  const health = await readBackupHealth(context.log.writer);

  return {
    state: 'on' as const,
    lastGoodAt: health.lastUploadAt === null ? null : new Date(health.lastUploadAt),
  };
}
