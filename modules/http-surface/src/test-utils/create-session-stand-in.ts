import type { CheckedSession, SessionPort } from '../types.ts';

export interface SessionStandIn extends SessionPort {
  // Makes a code that enrols one device.
  readonly issueCode: (code: string) => void;

  // Ends a session the way a revoke made anywhere would.
  readonly revoke: (sessionID: string) => void;

  // Ends the session once its next check has answered live, as a revoke that lands in between does.
  readonly revokeAfterNextCheck: (sessionID: string) => void;

  // Makes every later call answer stopped, as a host that is stopping does.
  readonly stop: () => void;

  // Makes every later check fail with the error, as one of a store that can't be read does.
  readonly fail: (error: Error) => void;
}

// Sessions kept in memory, standing in for the devices feature in the transport's tests.
export function createSessionStandIn(): SessionStandIn {
  const codes = new Set<string>();
  const clientActionIDs = new Set<string>();
  const sessions = new Map<string, { sessionID: string; live: boolean }>();

  // The sessions that a check still finds live, and the next one doesn't.
  const leaving = new Set<string>();

  let stopped = false;
  let failure: Error | null = null;

  return {
    issueCode: (code) => {
      codes.add(code);
    },
    revoke(sessionID) {
      for (const session of sessions.values()) {
        if (session.sessionID === sessionID) {
          session.live = false;
        }
      }
    },
    revokeAfterNextCheck: (sessionID) => {
      leaving.add(sessionID);
    },
    stop: () => {
      stopped = true;
    },
    fail: (error) => {
      failure = error;
    },
    check(token) {
      const session = sessions.get(token);

      if (stopped) {
        return Promise.resolve({ kind: 'stopped' });
      }

      if (failure !== null) {
        return Promise.resolve({ kind: 'failed', step: 'read-session', error: failure });
      }

      const checked: CheckedSession =
        session?.live === true
          ? { kind: 'live', sessionID: session.sessionID }
          : { kind: 'refused' };

      if (session !== undefined && leaving.delete(session.sessionID)) {
        session.live = false;
      }

      return Promise.resolve(checked);
    },
    enrol(input) {
      if (stopped) {
        return Promise.resolve({ kind: 'stopped' });
      }

      if (clientActionIDs.has(input.clientActionID)) {
        return Promise.resolve({ kind: 'reused' });
      }

      clientActionIDs.add(input.clientActionID);

      if (!codes.delete(input.code)) {
        return Promise.resolve({ kind: 'invalid-code' });
      }

      const sessionID = `session-${sessions.size + 1}`;
      const token = `token-${sessions.size + 1}`;

      sessions.set(token, { sessionID, live: true });

      return Promise.resolve({ kind: 'enrolled', sessionID, token });
    },
    signOut(sessionID) {
      const session = [...sessions.values()].find(
        (item) => item.sessionID === sessionID && item.live,
      );

      if (session === undefined) {
        return Promise.resolve({ kind: 'not-found' });
      }

      session.live = false;

      return Promise.resolve({ kind: 'signed-out', signedOutAtMs: 5000 });
    },
  };
}
