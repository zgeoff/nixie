import { isPossibleToken } from '@heynixie/devices';
import type { DeviceOperations, TokenSession } from '@heynixie/devices';
import type { CheckedSession, SessionPort } from '@heynixie/http-surface';
import type { Capability } from '@heynixie/kernel';

export interface SessionDeps {
  // Bound to the http transport, for the caller before sign-in: it reaches enrol alone.
  readonly signIn: Capability<Pick<DeviceOperations, 'devices.enrol'>>;

  // Yours on the session that signs out, so its own action ends it.
  readonly openSignOut: (
    sessionID: string,
  ) => Capability<Pick<DeviceOperations, 'devices.sign-out'>>;

  // Reads a token's session and records a live session's use, each outside any action, so a check
  // leaves no noise in activity. Either throws once the host has stopped.
  readonly readTokenSession: (token: string) => Promise<TokenSession>;
  readonly recordUse: (sessionID: string) => Promise<void>;

  // Whether nixie has begun to stop, and still true once it has stopped.
  readonly isStopping: () => boolean;
}

// Sessions on the devices feature. A stopped host answers stopped, so the transport keeps the
// session and the client retries. Any other outcome is a wiring fault, such as a policy that asks
// about a sign-in, or a store that can't be read, and fails the check or throws.
export function buildSessionPort(deps: SessionDeps): SessionPort {
  return {
    check: async (token, options) => {
      if (!isPossibleToken(token)) {
        return { kind: 'refused' };
      }

      if (deps.isStopping()) {
        return { kind: 'stopped' };
      }

      let session: TokenSession;

      try {
        session = await deps.readTokenSession(token);
      } catch (error) {
        return toUnchecked(deps, 'reading the session failed', error);
      }

      if (deps.isStopping()) {
        return { kind: 'stopped' };
      }

      if (session.kind === 'refused') {
        return session;
      }

      if (options.for === 'call' && session.isUseDue) {
        try {
          await deps.recordUse(session.sessionID);
        } catch (error) {
          return toUnchecked(deps, "recording the session's use failed", error);
        }
      }

      return { kind: 'live', sessionID: session.sessionID };
    },
    enrol: async (input) => {
      const result = await deps.signIn.act('devices.enrol', input);

      if (result.kind === 'stopped') {
        return { kind: 'stopped' };
      }

      if (result.kind === 'invalid' && result.issues.every((issue) => issue.path[0] === 'code')) {
        return { kind: 'invalid-code' };
      }

      if (result.kind !== 'done') {
        throw new Error(`devices.enrol ended ${result.kind}`);
      }

      return result.value;
    },
    signOut: async (sessionID) => {
      const result = await deps.openSignOut(sessionID).act('devices.sign-out', { sessionID });

      if (result.kind === 'stopped') {
        return { kind: 'stopped' };
      }

      if (result.kind !== 'done') {
        throw new Error(`devices.sign-out ended ${result.kind}`);
      }

      return result.value;
    },
  };
}

// A read or a write that a stop cut off throws no error that names the stop, so the port asks whether
// nixie is stopping. The client then keeps its session, and its next check records a use still due.
function toUnchecked(deps: SessionDeps, what: string, error: unknown): CheckedSession {
  if (deps.isStopping()) {
    return { kind: 'stopped' };
  }

  const reason = error instanceof Error ? error.message : String(error);

  return { kind: 'failed', reason: `${what}: ${reason}` };
}
