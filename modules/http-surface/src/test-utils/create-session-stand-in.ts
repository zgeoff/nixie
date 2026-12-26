import type { WireActionResult } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
import type {
  Caller,
  CheckedSession,
  LockedBy,
  OpenCapability,
  OperationCapability,
  SessionPort,
} from '../types.ts';

export interface SessionStandIn extends SessionPort {
  // Makes a code that enrols one device, as a session of the kind.
  readonly issueCode: (code: string, sessionKind?: string) => void;

  // Enrols a device from a fresh code, past the transport.
  readonly signIn: (sessionKind?: string) => { readonly sessionID: string; readonly token: string };

  // Ends a session the way a revoke made anywhere would.
  readonly revoke: (sessionID: string) => void;

  // Locks a session, by a lock you press unless it says idle, and tells whoever waits.
  readonly lock: (sessionID: string, by?: 'by-user' | 'idle') => void;

  // Locks a session with nobody told, as when the wait for its lock is late.
  readonly lockQuietly: (sessionID: string, by?: 'by-user' | 'idle') => void;

  // Lets a session run the operation while it is locked that way.
  readonly allowWhileLocked: (operation: string, by: 'by-user' | 'idle') => void;

  // Ends the session with nobody told, as one that went unused for too long.
  readonly lapse: (sessionID: string) => void;

  // Ends the session once its next check has answered live, as a revoke that lands in between does.
  readonly revokeAfterNextCheck: (sessionID: string) => void;

  // Locks the browser once its next check has answered open, as a lock that falls in between does.
  readonly lockAfterNextCheck: (sessionID: string) => void;

  // Makes every later call answer stopped, as a host that is stopping does.
  readonly stop: () => void;

  // Makes every later check fail with the error, as one of a store that can't be read does.
  readonly fail: (error: Error) => void;

  // Makes every later check of an open feed fail with the error, and none of a request.
  readonly failOpen: (error: Error) => void;

  // Makes every later check hold its answer back, as one of a store that is busy does, until the
  // function it returns is called.
  readonly holdChecks: () => () => void;

  // Makes every wait for the end or the lock of a session fail.
  readonly failWaits: (reason: string) => void;

  // Opens the capability for each caller, with the sign-in and the sign-out of this stand-in beside
  // its operations, and denies whatever an ended or a locked session asks, as the devices guard does.
  readonly openOver: (capability: OperationCapability) => OpenCapability;

  // How many waits for the end of a session are open.
  readonly countWaits: () => number;

  // Removes the one passkey, which every stand-in starts with.
  readonly removePasskey: () => void;

  // What the transport passed on to begin and to finish a passkey, in order.
  readonly passkeyRequests: readonly unknown[];

  // The session of each token that was refused, in order.
  readonly refusals: readonly (string | null)[];
}

interface StandInSession {
  readonly sessionID: string;
  readonly sessionKind: string;
  readonly deviceName: string;
  live: boolean;
  lock: LockedBy;
  lockNumber: number;
}

interface StandInState {
  askedCount: number;
  hasPasskey: boolean;
  isStopped: boolean;
  failure: Error | null;
  waitFailure: string | null;
  held: Promise<void> | null;
  openFailure: Error | null;
}

// The token of a reader, which has no session.
const READER_TOKEN = 'reader-token';

// Sessions kept in memory, standing in for the devices service in the transport's tests.
export function createSessionStandIn(): SessionStandIn {
  const codes = new Map<string, string>();
  const knownCodes = new Set<string>();
  const clientActionIDs = new Set<string>();
  const sessions = new Map<string, StandInSession>();

  // What each tap was asked for, by its challenge, and the sessions with a window open.
  const asked = new Map<string, string>();
  const windows = new Set<string>();

  const refusals: (string | null)[] = [];
  const passkeyRequests: unknown[] = [];

  const waits = new Set<{
    sessionID: string;
    until: 'ended' | 'locked';
    closed: PromiseWithResolvers<'ended' | 'locked'>;
  }>();

  // How each session closed that the waits were told of.
  const told = new Map<string, 'ended' | 'locked'>();
  const allowed = new Set<string>(['devices.read-lock by-user', 'devices.read-lock idle']);

  // The sessions that a check still finds live, and the next one doesn't.
  const leaving = new Set<string>();

  // The same for a lock.
  const locking = new Set<string>();

  const state: StandInState = {
    askedCount: 0,
    hasPasskey: true,
    isStopped: false,
    held: null,
    failure: null,
    openFailure: null,
    waitFailure: null,
  };

  const findSession = (sessionID: string) =>
    [...sessions.values()].find((session) => session.sessionID === sessionID);

  const lapse = (sessionID: string) => {
    const session = findSession(sessionID);

    if (session !== undefined) {
      session.live = false;
    }
  };

  const revoke = (sessionID: string) => {
    lapse(sessionID);

    told.set(sessionID, 'ended');

    for (const wait of waits) {
      if (wait.sessionID === sessionID) {
        wait.closed.resolve('ended');
      }
    }
  };

  const lockQuietly = (sessionID: string, by: 'by-user' | 'idle' = 'by-user') => {
    const session = findSession(sessionID);

    if (session !== undefined) {
      session.lock = by;
      session.lockNumber += by === 'by-user' ? 1 : 0;
    }
  };

  const lock: SessionStandIn['lock'] = (sessionID, by) => {
    lockQuietly(sessionID, by);

    told.set(sessionID, 'locked');

    for (const wait of waits) {
      if (wait.sessionID === sessionID && wait.until === 'locked') {
        wait.closed.resolve('locked');
      }
    }
  };

  const readLockOf = (session: StandInSession) => ({
    isLocked: session.lock !== 'open',
    lockNumber: session.lockNumber,
    afterMinutes: null,
    locksAtMs: null,
    nowMs: 1000,
  });

  const canRunLocked: SessionStandIn['canRunLocked'] = (operation, by) =>
    allowed.has(`${operation} ${by}`);

  const enrol = (input: unknown): unknown => {
    const fields = isRecord(input) ? input : {};
    const clientActionID = String(fields['clientActionID']);
    const code = String(fields['code']);

    if (clientActionIDs.has(clientActionID)) {
      return { kind: 'reused' };
    }

    clientActionIDs.add(clientActionID);

    const sessionKind = codes.get(code);

    if (sessionKind === undefined) {
      return { kind: 'invalid-code' };
    }

    codes.delete(code);

    const number = String(sessions.size + 1);
    const session = { sessionID: `session-${number}`, token: `token-${number}` };

    sessions.set(session.token, {
      sessionID: session.sessionID,
      sessionKind,
      deviceName: String(fields['deviceName']),
      live: true,
      lock: 'open',
      lockNumber: 0,
    });

    return { kind: 'enrolled', ...session };
  };

  const signOut = (sessionID: string): unknown => {
    revoke(sessionID);

    return { ended: [findSession(sessionID)?.deviceName ?? null] };
  };

  // What this stand-in answers in place of the capability, or null for what it leaves to it.
  const pickAnswer = (caller: Caller, name: string, input: unknown): WireActionResult | null => {
    if (state.isStopped) {
      return { kind: 'stopped', hasBegun: false };
    }

    if (caller.kind === 'session' && findSession(caller.sessionID)?.live !== true) {
      return {
        kind: 'denied',
        actionID: 'action-denied',
        reason: { text: 'The device that asked for this was signed out.', credits: [] },
      };
    }

    const by = caller.kind === 'session' ? findSession(caller.sessionID)?.lock : 'open';

    if (
      by !== undefined &&
      by !== 'open' &&
      name !== 'devices.sign-out' &&
      !canRunLocked(name, by)
    ) {
      return {
        kind: 'denied',
        actionID: 'action-locked',
        reason: { text: 'The browser that asked for this is locked.', credits: [] },
        canRetry: true,
      };
    }

    if (caller.kind === 'signed-out' && name === 'devices.enrol') {
      return { kind: 'done', actionID: 'action-enrol', value: enrol(input) };
    }

    return caller.kind === 'session' && name === 'devices.sign-out'
      ? { kind: 'done', actionID: 'action-sign-out', value: signOut(caller.sessionID) }
      : null;
  };

  return {
    sessionKinds: [
      { name: 'app', actor: { id: 'actor-you', label: 'you' }, hasFeed: true },
      { name: 'screen', actor: { id: 'actor-screen', label: 'screen' } },
      { name: 'reader', actor: { id: 'actor-reader', label: 'reader' } },
    ],
    refusals,
    passkeyRequests,
    countWaits: () => waits.size,
    issueCode: (code, sessionKind = 'app') => {
      codes.set(code, sessionKind);
      knownCodes.add(code);
    },
    signIn: (sessionKind = 'app') => {
      const number = String(sessions.size + 1);
      const signedIn = { sessionID: `session-${number}`, token: `token-${number}` };

      sessions.set(signedIn.token, {
        sessionID: signedIn.sessionID,
        sessionKind,
        deviceName: 'Laptop',
        live: true,
        lock: 'open',
        lockNumber: 0,
      });

      return signedIn;
    },
    revoke,
    lock,
    lockQuietly,
    allowWhileLocked: (operation, by) => {
      allowed.add(`${operation} ${by}`);
    },
    canRunLocked,
    operations: { enrol: 'devices.enrol', signOut: 'devices.sign-out' },
    unlock: (request) => {
      const session = findSession(request.sessionID);

      if (session === undefined || session.lockNumber !== request.lockNumber) {
        return Promise.resolve({
          kind: 'refused',
          why: 'newer-lock',
          lock: {
            isLocked: true,
            lockNumber: session?.lockNumber ?? 0,
            afterMinutes: null,
            locksAtMs: null,
            nowMs: 1000,
          },
        });
      }

      session.lock = 'open';
      session.lockNumber += 1;

      told.delete(request.sessionID);

      return Promise.resolve({ kind: 'open', lock: readLockOf(session) });
    },
    findClose: (sessionID) => told.get(sessionID) ?? null,
    recordInput: (sessionID, lockNumber) => {
      const isCurrent = findSession(sessionID)?.lockNumber === lockNumber;
      const recorded = isCurrent ? { locksAtMs: 61_000 } : null;

      return Promise.resolve(recorded);
    },
    lapse,
    revokeAfterNextCheck: (sessionID) => {
      leaving.add(sessionID);
    },
    lockAfterNextCheck: (sessionID) => {
      locking.add(sessionID);
    },
    stop: () => {
      state.isStopped = true;
    },
    fail: (error) => {
      state.failure = error;
    },
    failOpen: (error) => {
      state.openFailure = error;
    },
    holdChecks: () => {
      const released = Promise.withResolvers<void>();

      state.held = released.promise;

      return () => {
        state.held = null;

        released.resolve();
      };
    },
    failWaits: (reason) => {
      state.waitFailure = reason;

      for (const wait of waits) {
        wait.closed.reject(new Error(reason));
      }
    },
    openOver: (capability) => (caller) => ({
      ...capability,
      actByName: (name, input, options) => {
        const answer = pickAnswer(caller, name, input);

        return answer === null
          ? capability.actByName(name, input, options)
          : Promise.resolve(answer);
      },
    }),
    sessions: {
      check: async (token, options) => {
        if (state.isStopped) {
          return { kind: 'stopped' };
        }

        const failure = state.failure ?? (options?.for === 'open' ? state.openFailure : null);

        if (failure !== null) {
          return { kind: 'failed', step: 'read-session', error: failure };
        }

        if (token === READER_TOKEN) {
          return { kind: 'live', sessionID: null, sessionKind: 'reader', lock: 'open' };
        }

        const session = sessions.get(token);

        const checked: CheckedSession =
          session?.live === true
            ? {
                kind: 'live',
                sessionID: session.sessionID,
                sessionKind: session.sessionKind,
                lock: session.lock,
              }
            : { kind: 'refused', sessionID: session?.sessionID ?? null };

        if (session !== undefined && leaving.delete(session.sessionID)) {
          revoke(session.sessionID);
        }

        if (session !== undefined && locking.delete(session.sessionID)) {
          lock(session.sessionID);
        }

        await state.held;

        return checked;
      },
      checkCode: (code) => {
        if (state.isStopped) {
          return Promise.resolve('stopped');
        }

        const checked = knownCodes.has(code) ? 'open' : 'closed';

        return Promise.resolve(checked);
      },
      readDeviceName: (sessionID) => Promise.resolve(findSession(sessionID)?.deviceName ?? null),
      readLock: (sessionID) => {
        const session = findSession(sessionID);
        const view = session?.live === true ? readLockOf(session) : null;

        return Promise.resolve(view);
      },
    },
    removePasskey: () => {
      state.hasPasskey = false;
    },
    taps: {
      ask: (request) => {
        if (!state.hasPasskey) {
          return Promise.resolve({ kind: 'no-passkey' });
        }

        state.askedCount += 1;

        const challenge = `challenge-${String(state.askedCount)}`;

        asked.set(challenge, JSON.stringify([request.sessionID, request.purpose]));

        return Promise.resolve({
          kind: 'asked',
          options: {
            challenge,
            rpId: 'nixie.test',
            timeout: 300_000,
            allowCredentials: [{ id: 'passkey-1', type: 'public-key' }],
            userVerification: 'required',
            ...(typeof request.salt === 'string'
              ? { extensions: { prf: { eval: { first: request.salt } } } }
              : {}),
          },
          passkeys: [{ credentialID: 'passkey-1', passkeyID: 'passkey-1' }],
        });
      },

      // The challenge stands for its signature.
      verify: (request) => {
        const challenge = String(request.evidence);
        const purpose = asked.get(challenge);

        asked.delete(challenge);

        if (purpose === undefined) {
          return Promise.resolve({ kind: 'refused', why: 'unknown-challenge' });
        }

        if (purpose !== JSON.stringify([request.sessionID, request.purpose])) {
          return Promise.resolve({ kind: 'refused', why: 'other-purpose' });
        }

        return Promise.resolve({
          kind: 'tapped',
          passkeyID: 'passkey-1',
          presence: { transport: 'http', evidence: { kind: 'tap' } },
          settle: (isNewAndDone) => {
            if (isNewAndDone) {
              windows.add(request.sessionID);
            }

            return Promise.resolve();
          },
        });
      },
      readWindow: (sessionID) => {
        const presence = { transport: 'http', evidence: { kind: 'window' } };
        const open = windows.has(sessionID) ? presence : null;

        return Promise.resolve(open);
      },
      readHasPasskey: () => Promise.resolve(state.hasPasskey),
    },
    passkeys: {
      begin: (request) => {
        passkeyRequests.push(request);

        return Promise.resolve({ kind: 'refused', why: 'bad-code' });
      },
      finish: (request) => {
        passkeyRequests.push(request);

        return Promise.resolve({ kind: 'refused', why: 'lapsed' });
      },
    },
    recordRefusedToken: (sessionID) => {
      refusals.push(sessionID);

      return Promise.resolve();
    },
    waitForClose: async (request) => {
      if (state.waitFailure !== null) {
        throw new Error(state.waitFailure);
      }

      const session = findSession(request.sessionID);

      const answer = (close: 'ended' | 'locked') => {
        request.onClose?.(close);

        return close;
      };

      if (session?.live !== true) {
        return answer('ended');
      }

      if (request.until === 'locked' && session.lock !== 'open') {
        return answer('locked');
      }

      const wait = {
        sessionID: request.sessionID,
        until: request.until,
        closed: Promise.withResolvers<'ended' | 'locked'>(),
      };

      const onAbort = () => {
        wait.closed.reject(new Error('the wait was given up'));
      };

      waits.add(wait);
      request.signal.addEventListener('abort', onAbort, { once: true });

      try {
        const close = await wait.closed.promise;

        return answer(close);
      } finally {
        waits.delete(wait);
        request.signal.removeEventListener('abort', onAbort);
      }
    },
  };
}
