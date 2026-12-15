// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { adminStore } from './admin-store';
import { checkMockAdminPasskey } from './check-mock-admin-passkey';
import { mockImplementer } from './mock-implementer';
import { requireMockSession } from './require-mock-session';

const admin = mockImplementer.admin;

export const mockAdminProcedures = {
  readHealth: admin.readHealth.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    return adminStore.health.current;
  }),

  readModelKeys: admin.readModelKeys.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    return { keys: adminStore.modelKeys.all() };
  }),

  setModelKey: admin.setModelKey.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;

    await checkMockAdminPasskey(`set_model_key:${input.name}`, input.passkey, options.errors);

    const slot = adminStore.modelKeys.findFirst((query) => query.where({ name: input.name }));

    if (slot === undefined) {
      throw options.errors.MODEL_KEY_UNKNOWN();
    }

    const fingerprint = `fp${String(input.key.length).padStart(6, '0')}`;

    await adminStore.modelKeys.update(slot, {
      data: (draft) => {
        draft.fingerprint = fingerprint;

        draft.updatedAt = new Date();
      },
    });

    return { fingerprint };
  }),
};
