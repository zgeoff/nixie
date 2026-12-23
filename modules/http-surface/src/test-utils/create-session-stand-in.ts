import type { WireActionResult } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
import type {
  Caller,
  CheckedSession,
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

  // Ends the session with nobody told, as one that went unused for too long.
  readonly lapse: (sessionID: string) => void;

  // Ends the session once its next check has answered live, as a revoke that lands in between does.
  readonly revokeAfterNextCheck: (sessionID: string) => void;

  // Makes every later call answer stopped, as a host that is stopping does.
  readonly stop: () => void;

  // Makes every later check fail with the error, as one of a store that can't be read does.
  readonly fail: (error: Error) => void;

  // Makes every later check of an open feed fail with the error, and none of a request.
  readonly failOpen: (error: Error) => void;

  // Makes every later check hold its answer back, as one of a store that is busy does, until the
  // function it returns is called.
  readonly holdChecks: () => () => void;

  // Makes every wait for the end of a session fail.
  readonly failWaits: (reason: string) => void;

  // Opens the capability for each caller, with the sign-in and the sign-out of this stand-in beside
  // its operations, and denies whatever an ended session asks, as the devices guard does.
  readonly openOver: (capability: OperationCapability) => OpenCapability;

  // How many waits for the end of a session are open.
  readonly countWaits: () => number;

  // Removes the one passkey, which every stand-in starts with.
  readonly removePasskey: () => void;

  // The session of each token that was refused, in order.
  readonly refusals: readonly (string | null)[];
}

interface StandInSession {
  readonly sessionID: string;
  readonly sessionKind: string;
  readonly deviceName: string;
  live: boolean;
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

  const waits = new Set<{ sessionID: string; closed: PromiseWithResolvers<'ended'> }>();

  // The sessions that a check still finds live, and the next one doesn't.
  const leaving = new Set<string>();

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

    for (const wait of waits) {
      if (wait.sessionID === sessionID) {
        wait.closed.resolve('ended');
      }
    }
  };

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
      });

      return signedIn;
    },
    revoke,
    lapse,
    revokeAfterNextCheck: (sessionID) => {
      leaving.add(sessionID);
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
          return { kind: 'live', sessionID: null, sessionKind: 'reader' };
        }

        const session = sessions.get(token);

        const checked: CheckedSession =
          session?.live === true
            ? { kind: 'live', sessionID: session.sessionID, sessionKind: session.sessionKind }
            : { kind: 'refused', sessionID: session?.sessionID ?? null };

        if (session !== undefined && leaving.delete(session.sessionID)) {
          revoke(session.sessionID);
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
          },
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
      begin: () => Promise.resolve({ kind: 'refused', why: 'bad-code' }),
      finish: () => Promise.resolve({ kind: 'refused', why: 'lapsed' }),
    },
    recordRefusedToken: (sessionID) => {
      refusals.push(sessionID);

      return Promise.resolve();
    },
    waitForClose: async (request) => {
      if (state.waitFailure !== null) {
        throw new Error(state.waitFailure);
      }

      if (findSession(request.sessionID)?.live !== true) {
        return 'ended';
      }

      const wait = { sessionID: request.sessionID, closed: Promise.withResolvers<'ended'>() };

      const onAbort = () => {
        wait.closed.reject(new Error('the wait was given up'));
      };

      waits.add(wait);
      request.signal.addEventListener('abort', onAbort, { once: true });

      try {
        return await wait.closed.promise;
      } finally {
        waits.delete(wait);
        request.signal.removeEventListener('abort', onAbort);
      }
    },
  };
}
