import { defineFeature } from '@heynixie/kernel';
import type { ServiceContext } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { DEFAULT_PASSKEY_WINDOW_MINUTES, DEVICES_SERVICE, SESSION_IDLE_MS } from './constants.ts';
import { makeGuard } from './guard/make-guard.ts';
import { createSessionWaits } from './life/create-session-waits.ts';
import { waitUntilClosed } from './life/wait-until-closed.ts';
import { writeSessionEnds } from './life/write-session-ends.ts';
import { createInputTimes } from './lock/create-input-times.ts';
import { makeCanRunLocked } from './lock/make-can-run-locked.ts';
import { toLockView } from './lock/to-lock-view.ts';
import { writeInput } from './lock/write-input.ts';
import { writeUnlock } from './lock/write-unlock.ts';
import { buildEnrol } from './operations/build-enrol.ts';
import { buildIssueCode } from './operations/build-issue-code.ts';
import { buildIssueOperatorCode } from './operations/build-issue-operator-code.ts';
import { buildListPasskeys } from './operations/build-list-passkeys.ts';
import { buildListSessions } from './operations/build-list-sessions.ts';
import { buildLock } from './operations/build-lock.ts';
import { buildReadLock } from './operations/build-read-lock.ts';
import { buildRename } from './operations/build-rename.ts';
import { buildRevokePasskey } from './operations/build-revoke-passkey.ts';
import { buildRevoke } from './operations/build-revoke.ts';
import { buildSetAutoLock } from './operations/build-set-auto-lock.ts';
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
import { readPasskey } from './state/read-passkey.ts';
import { readSessionStanding } from './state/read-session-standing.ts';
import { readSession } from './state/read-session.ts';
import { readTokenSession } from './state/read-token-session.ts';
import type { TokenSession } from './state/read-token-session.ts';
import { writeRefusal } from './state/write-refusal.ts';
import { writeSessionUse } from './state/write-session-use.ts';
import { createTaps } from './taps/create-taps.ts';
import { makeIsPresent } from './taps/make-is-present.ts';
import type {
  CheckedSession,
  DeviceTables,
  DevicesOptions,
  DevicesService,
  PasskeyHooks,
  PasskeyReads,
} from './types.ts';
import { parsePasskeyAddress } from './webauthn/parse-passkey-address.ts';

const LAPSE_EVERY_MS = 60 * 60 * 1000;

// The devices service: who is signed in, on what device, and as which kind of session. It owns the
// sign-in codes, the sessions with their tokens, the passkeys and their taps, and the end of each.
export function createDevices(
  options: DevicesOptions & { readonly passkeyHooks: PasskeyHooks },
): DevicesService & PasskeyReads;

export function createDevices(options: DevicesOptions): DevicesService;

export function createDevices(options: DevicesOptions): DevicesService & PasskeyReads {
  const kinds = resolveSessionKinds(options);
  const waits = createSessionWaits();
  const inputs = createInputTimes();
  const canRunLocked = makeCanRunLocked(options.whileLocked ?? []);
  const running: { context: ServiceContext | null } = { context: null };

  const readContext = (): ServiceContext => {
    invariant(running.context !== null, 'the devices service is not running');

    return running.context;
  };

  const kit = defineFeature<DeviceTables>()({
    name: DEVICES_SERVICE,
    subjects: {
      session: { shortIDPrefix: 'ses', forget: 'never' },
      code: { shortIDPrefix: 'sgn', forget: 'never' },
      passkey: { shortIDPrefix: 'psk', forget: 'never' },
      'unknown-token': { shortIDPrefix: 'unt', forget: 'never' },
    },
    migrations: DEVICE_MIGRATIONS,
  });

  const address = options.origin === null ? null : parsePasskeyAddress(options.origin);

  const taps = createTaps({
    kit,
    address,
    transport: options.transport,
    inputs,
    windowMs: (options.passkeyWindowMinutes ?? DEFAULT_PASSKEY_WINDOW_MINUTES) * 60_000,
    readContext,
  });

  const passkeyEndParts = { hooks: options.passkeyHooks, onEnded: taps.endPasskey };

  const passkeys = createPasskeys({
    kit,
    address,
    firstKind: kinds.first.name,
    taps: taps.port,
    inputs,
    readContext,
    endParts: passkeyEndParts,
  });

  const endParts = {
    onSessionEnd: options.onSessionEnd ?? [],
    onEnded: (sessionID: string) => {
      waits.end(sessionID);
      inputs.endSession(sessionID);
      taps.endSession(sessionID);
      passkeys.endSession(sessionID);
    },
  };

  const readToken = kit.readPort((tx, token: string) => readTokenSession(tx, inputs, token));
  const recordUse = kit.port(writeSessionUse);
  const recordRefusal = kit.port(writeRefusal);
  const isRefusalDue = kit.readPort(readIsRefusalDue);
  const readName = kit.readPort(readDeviceName);
  const isCodeUsable = kit.readPort(readIsCodeUsable);

  const isLive = kit.readPort(async (tx, sessionID: string) => {
    const session = await readSession(tx, 'session_id', sessionID);

    return session !== undefined && isSessionLive(session, tx.nowMs);
  });

  const readStanding = kit.readPort((tx, sessionID: string) =>
    readSessionStanding(tx, inputs, sessionID),
  );

  const readLock = kit.readPort(async (tx, sessionID: string) => {
    const session = await readSession(tx, 'session_id', sessionID);

    return session === undefined || !isSessionLive(session, tx.nowMs)
      ? null
      : inputs.getLock(session, tx.nowMs);
  });

  const recordInput = kit.port((tx, sessionID: string, lockNumber: number) =>
    writeInput(tx, inputs, { sessionID, lockNumber }),
  );

  const openLock = kit.port((tx, unlocking: Parameters<typeof writeUnlock>[2]) =>
    writeUnlock(tx, inputs, unlocking),
  );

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
        'devices.list': buildListSessions(kit, inputs),
        'devices.rename': buildRename(kit),
        'devices.revoke': buildRevoke(kit, endParts),
        'devices.sign-out': buildSignOut(kit, endParts),
        'devices.sign-out-all': buildSignOutAll(kit, endParts),
        'devices.list-passkeys': buildListPasskeys(kit, options.passkeyHooks),
        'devices.revoke-passkey': buildRevokePasskey(kit, passkeyEndParts, options.passkeyHooks),
        'devices.read-lock': buildReadLock(kit, inputs),
        'devices.lock': buildLock(kit, {
          kinds,
          origin: address?.origin ?? null,
          onLockByHand: options.onLockByHand ?? [],
          onLocked: waits.lock,
        }),
        'devices.set-auto-lock': buildSetAutoLock(kit, kinds, waits.change),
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
          inputs.clear();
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
          return { kind: 'live', sessionID: null, sessionKind: fixed, lock: 'open' };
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

        // Nobody uses a locked browser.
        if (
          session.isUseDue &&
          session.lock === 'open' &&
          (check.for === 'call' || kind.staysWhileOpen === true)
        ) {
          try {
            await context.write((tx) => recordUse(tx.wired, sessionID));
          } catch (error) {
            return toUnchecked('record-use', error);
          }
        }

        return { kind: 'live', sessionID, sessionKind: kind.name, lock: session.lock };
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
      readLock: (sessionID) =>
        readContext().read(async (tx) => {
          const lock = await readLock(tx.wired, sessionID);

          return lock === null ? null : toLockView(lock, tx.nowMs);
        }),
    },
    recordRefusedToken: async (sessionID) => {
      const context = readContext();

      // Read first, so a stranger's guesses never queue for the one writer.
      const isDue = await context.read((tx) => isRefusalDue(tx.wired, sessionID));

      if (isDue) {
        await context.write((tx) => recordRefusal(tx.wired, sessionID));
      }
    },
    waitForClose: (request) => {
      const context = readContext();

      return waitUntilClosed(
        {
          waits,
          clock: context.clock,
          readStanding: (sessionID) => context.read((tx) => readStanding(tx.wired, sessionID)),
        },
        request,
      );
    },
    findClose: (sessionID) => {
      const context = running.context;

      if (context === null) {
        return null;
      }

      const nowMs = context.clock.now();

      return waits.findClose(sessionID, (session) => inputs.getLock(session, nowMs).by !== 'open');
    },
    recordInput: (sessionID, lockNumber) =>
      readContext().write((tx) => recordInput(tx.wired, sessionID, lockNumber)),
    unlock: async (request) => {
      const context = readContext();
      const sessionID = request.sessionID;
      const lockNumber = request.lockNumber;

      // Asked before the tap is spent, so a repeat of an unlock that worked hears how the lock stands.
      const lock = await context.read(async (tx) => {
        const now = await readLock(tx.wired, sessionID);

        return now === null ? null : toLockView(now, tx.nowMs);
      });

      if (lock !== null && lock.lockNumber !== lockNumber) {
        return { kind: 'refused', why: 'newer-lock', lock };
      }

      const tap = await taps.port.verify({
        sessionID,
        purpose: { kind: 'unlock', lockNumber },
        evidence: request.evidence,
      });

      return tap.kind === 'refused'
        ? tap
        : context.write((tx) =>
            openLock(tx.wired, { sessionID, lockNumber, passkeyID: tap.passkeyID }),
          );
    },
    canRunLocked,
    operations: { enrol: 'devices.enrol', signOut: 'devices.sign-out' },
    sessionKinds: options.sessionKinds,
    taps: taps.port,
    passkeys: passkeys.port,
    isPresent: makeIsPresent(options.transport),
    guard: makeGuard(kit, { kinds, transport: options.transport, inputs, canRunLocked }),
    isSessionLive: isLive,
    isPasskeyLive: kit.readPort(async (tx, passkeyID: string) => {
      const passkey = await readPasskey(tx, 'passkey_id', passkeyID);

      return passkey?.ended_at_ms === null;
    }),
    hasPasskeyEnded: kit.readPort(async (tx, passkeyID: string) => {
      const passkey = await readPasskey(tx, 'passkey_id', passkeyID);

      return passkey !== undefined && passkey.ended_at_ms !== null;
    }),
    isSessionOpen: kit.readPort(async (tx, sessionID: string) => {
      const standing = await readSessionStanding(tx, inputs, sessionID);

      return standing.kind === 'open';
    }),
    hasLock: kit.readPort(async (tx, sessionID: string) => {
      const session = await readSession(tx, 'session_id', sessionID);

      const lock = session === undefined ? null : inputs.getLock(session, tx.nowMs);

      return lock !== null && (lock.by !== 'open' || lock.afterMinutes !== null);
    }),
    readDeviceName: readName,
  };
}
