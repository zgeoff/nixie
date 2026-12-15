// oxlint-disable new-cap -- oRPC names typed errors in capitals
import { mockImplementer } from './mock-implementer';
import { requireMockSession } from './require-mock-session';
import { store } from './store';

const sessions = mockImplementer.sessions;

export const mockClientLockProcedures = {
  lockState: sessions.lockState.handler((options) => readState(options)),
  lockChallenge: sessions.lockChallenge.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    return {
      challenge: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'),
      rpId: 'localhost',
      allowCredentials: [],
      userVerification: 'required' as const,
      timeout: 300_000,
    };
  }),
  lock: sessions.lock.handler((options) => {
    if (!readState(options).hasPasskey) {
      throw options.errors.NO_PASSKEY();
    }

    return writeState(options, true);
  }),
  configureLock: sessions.configureLock.handler((options) =>
    writeState(options, false, options.input.idleMs),
  ),
  unlock: sessions.unlock.handler((options) => writeState(options, false)),
  activity: sessions.activity.handler((options) => readState(options)),
};

interface RequestContext {
  readonly context: { readonly sessionToken?: string | undefined };
  readonly errors: { readonly UNAUTHORIZED: () => Error };
}

function readState(options: RequestContext) {
  const row = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

  return {
    sessionID: row.sessionID,
    hasPasskey: store.passkeyRows.all().some((key) => key.revokedAt === null),
    locked: row.locked,
    generation: row.lockGeneration,
    idleMs: row.idleMs,
    idleUntilMs: row.idleUntilMs,
    serverNowMs: Date.now(),
  };
}

async function writeState(options: RequestContext, locked: boolean, idleMs?: number | null) {
  const row = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

  await store.sessions.update(row, {
    data(draft) {
      draft.lockGeneration += 1;
      draft.locked = locked;

      if (idleMs !== undefined) {
        draft.idleMs = idleMs;
      }

      draft.idleUntilMs = locked || draft.idleMs === null ? null : Date.now() + draft.idleMs;
    },
  });

  return readState(options);
}
