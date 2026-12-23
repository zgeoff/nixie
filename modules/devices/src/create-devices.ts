import { defineFeature } from '@heynixie/kernel';
import type { ServiceContext } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { DEVICES_SERVICE, SESSION_IDLE_MS } from './constants.ts';
import { makeGuard } from './guard/make-guard.ts';
import { createSessionWaits } from './life/create-session-waits.ts';
import { writeSessionEnds } from './life/write-session-ends.ts';
import { buildEnrol } from './operations/build-enrol.ts';
import { buildIssueCode } from './operations/build-issue-code.ts';
import { buildIssueOperatorCode } from './operations/build-issue-operator-code.ts';
import { buildListPasskeys } from './operations/build-list-passkeys.ts';
import { buildListSessions } from './operations/build-list-sessions.ts';
import { buildRename } from './operations/build-rename.ts';
import { buildRevokePasskey } from './operations/build-revoke-passkey.ts';
import { buildRevoke } from './operations/build-revoke.ts';
import { buildSignOutAll } from './operations/build-sign-out-all.ts';
import { buildSignOut } from './operations/build-sign-out.ts';
import { createPasskeys } from './passkeys/create-passkeys.ts';
import { digestFixedToken } from './secrets/digest-fixed-token.ts';
import { isPossibleToken } from './secrets/is-possible-token.ts';
import { resolveSessionKinds } from './session-kinds/resolve-session-kinds.ts';
import { buildDeviceProjection } from './state/build-device-projection.ts';
import { DEVICE_MIGRATIONS } from './state/device-migrations.ts';
import { isSessionLive } from './state/is-session-live.ts';
import { readDeviceName } from './state/read-device-name.ts';
import { readIsCodeUsable } from './state/read-is-code-usable.ts';
import { readIsRefusalDue } from './state/read-is-refusal-due.ts';
import { readSession } from './state/read-session.ts';
import { readTokenSession } from './state/read-token-session.ts';
import type { TokenSession } from './state/read-token-session.ts';
import { writeRefusal } from './state/write-refusal.ts';
import { writeSessionUse } from './state/write-session-use.ts';
import { createTaps } from './taps/create-taps.ts';
import { makeIsPresent } from './taps/make-is-present.ts';
import type { CheckedSession, DeviceTables, DevicesOptions, DevicesService } from './types.ts';
import { parsePasskeyAddress } from './webauthn/parse-passkey-address.ts';

const LAPSE_EVERY_MS = 60 * 60 * 1000;

// The devices service: who is signed in, on what device, and as which kind of session. It owns the
// sign-in codes, the sessions with their tokens, the passkeys and their taps, and the end of each.
export function createDevices(options: DevicesOptions): DevicesService {
  const kinds = resolveSessionKinds(options);
  const waits = createSessionWaits();
  const running: { context: ServiceContext | null } = { context: null };

  const readContext = (): ServiceContext => {
    invariant(running.context !== null, 'the devices service is not running');

    return running.context;
  };

  const kit = defineFeature<DeviceTables>()({
    name: DEVICES_SERVICE,
    subjects: {
      session: { shortIDPrefix: 'ses', neverForgotten: true },
      code: { shortIDPrefix: 'sgn', neverForgotten: true },
      passkey: { shortIDPrefix: 'psk', neverForgotten: true },
      'unknown-token': { shortIDPrefix: 'unt', neverForgotten: true },
    },
    migrations: DEVICE_MIGRATIONS,
  });

  const address = options.origin === null ? null : parsePasskeyAddress(options.origin);
  const taps = createTaps({ kit, address, transport: options.transport, readContext });

  const passkeys = createPasskeys({
    kit,
    address,
    firstKind: kinds.first.name,
    taps: taps.port,
    readContext,
    onEnded: taps.endPasskey,
  });

  const endParts = {
    onSessionEnd: options.onSessionEnd ?? [],
    onEnded: (sessionID: string) => {
      waits.end(sessionID);
      taps.endSession(sessionID);
      passkeys.endSession(sessionID);
    },
  };

  const readToken = kit.readPort(readTokenSession);
  const recordUse = kit.port(writeSessionUse);
  const recordRefusal = kit.port(writeRefusal);
  const isRefusalDue = kit.readPort(readIsRefusalDue);
  const readName = kit.readPort(readDeviceName);
  const isCodeUsable = kit.readPort(readIsCodeUsable);

  const isLive = kit.readPort(async (tx, sessionID: string) => {
    const session = await readSession(tx, 'session_id', sessionID);

    return session !== undefined && isSessionLive(session, tx.nowMs);
  });

  // A read that the stop cut off names no stop in its error, so the service asks whether it still
  // runs. The client then keeps its session.
  const toUnchecked = (step: 'read-session' | 'record-use', error: unknown): CheckedSession => {
    if (running.context === null) {
      return { kind: 'stopped' };
    }

    return { kind: 'failed', step, error };
  };

  const lapse = kit.worker({
    name: 'lapse',
    everyMs: LAPSE_EVERY_MS,

    // It ends what already works no more, so a pause doesn't hold it.
    runsWhileHeld: true,
    work: async (ctx) => {
      await ctx.write(async (tx) => {
        const lapsed = await tx.db
          .selectFrom('devices_sessions')
          .select('session_id')
          .where('revoked_at_ms', 'is', null)
          .where('last_used_at_ms', '<', tx.nowMs - SESSION_IDLE_MS)
          .orderBy('session_id')
          .execute();

        if (lapsed.length > 0) {
          await writeSessionEnds(tx, endParts, {
            sessionIDs: lapsed.map((row) => row.session_id),
            how: 'lapsed',
            by: DEVICES_SERVICE,
          });
        }
      });
    },
  });

  return {
    key: DEVICES_SERVICE,
    owner: kit.feature({
      operations: {
        'devices.issue-code': buildIssueCode(kit, kinds),
        'devices.issue-operator-code': buildIssueOperatorCode(kit, kinds),
        'devices.enrol': buildEnrol(kit, kinds),
        'devices.list': buildListSessions(kit, kinds),
        'devices.rename': buildRename(kit),
        'devices.revoke': buildRevoke(kit, endParts),
        'devices.sign-out': buildSignOut(kit, endParts),
        'devices.sign-out-all': buildSignOutAll(kit, endParts),
        'devices.list-passkeys': buildListPasskeys(kit),
        'devices.revoke-passkey': buildRevokePasskey(kit, taps.endPasskey),
      },
      projections: [buildDeviceProjection(kit)],
      workers: [lapse],
    }),
    start: (_uses, context) => {
      running.context = context;

      return {
        stop: () => {
          running.context = null;

          waits.stop();
          taps.stop();
          passkeys.stop();

          return Promise.resolve([]);
        },
      };
    },
    sessions: {
      check: async (token, check) => {
        const context = running.context;

        if (context === null) {
          return { kind: 'stopped' };
        }

        if (!isPossibleToken(token)) {
          return { kind: 'refused', sessionID: null };
        }

        const fixed = kinds.findFixedKind(digestFixedToken(token));

        if (fixed !== null) {
          return { kind: 'live', sessionID: null, sessionKind: fixed };
        }

        let session: TokenSession;

        try {
          session = await context.read((tx) => readToken(tx.wired, token));
        } catch (error) {
          return toUnchecked('read-session', error);
        }

        if (session.kind === 'refused') {
          return session;
        }

        const sessionID = session.sessionID;
        const kind = kinds.findKind(session.sessionKind);

        // The distribution no longer has the kind, so nothing says what the session may do.
        if (kind === null) {
          return { kind: 'refused', sessionID };
        }

        if (session.isUseDue && (check.for === 'call' || kind.staysWhileOpen === true)) {
          try {
            await context.write((tx) => recordUse(tx.wired, sessionID));
          } catch (error) {
            return toUnchecked('record-use', error);
          }
        }

        return { kind: 'live', sessionID, sessionKind: kind.name };
      },
      checkCode: async (code) => {
        const context = running.context;

        if (context === null) {
          return 'stopped';
        }

        const isUsable = await context.read((tx) => isCodeUsable(tx.wired, code));

        return isUsable ? 'open' : 'closed';
      },
      readDeviceName: (sessionID) => readContext().read((tx) => readName(tx.wired, sessionID)),
    },
    recordRefusedToken: async (sessionID) => {
      const context = readContext();

      // Read first, so a stranger's guesses never queue for the one writer.
      const isDue = await context.read((tx) => isRefusalDue(tx.wired, sessionID));

      if (isDue) {
        await context.write((tx) => recordRefusal(tx.wired, sessionID));
      }
    },
    waitForClose: async (request) => {
      const context = readContext();

      // The wait begins before the read, so an end that commits between them is heard.
      const wait = waits.start(request.sessionID, request.signal);

      try {
        const isOpen = await context.read((tx) => isLive(tx.wired, request.sessionID));

        if (!isOpen) {
          return 'ended';
        }

        const closed = await wait.closed;

        request.signal.throwIfAborted();

        if (closed !== 'ended') {
          throw new Error('nixie stopped while a session was open');
        }

        return closed;
      } finally {
        wait.leave();
      }
    },
    sessionKinds: options.sessionKinds,
    taps: taps.port,
    passkeys: passkeys.port,
    isPresent: makeIsPresent(options.transport),
    guard: makeGuard(kit, kinds, options.transport),
    isSessionLive: isLive,
    readDeviceName: readName,
  };
}
