import type { DeviceOperations } from '@heynixie/devices';
import type { Capability } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { CheckedSession, OperationCapability, SessionPort } from '../types.ts';

export interface SessionDeps {
  // Bound to the http transport, for the caller before sign-in: it reaches enrol and check alone.
  readonly signIn: Capability<Pick<DeviceOperations, 'devices.enrol' | 'devices.check'>>;

  // Yours, so only you sign a session out.
  readonly you: Capability<Pick<DeviceOperations, 'devices.sign-out'>>;

  // What each kind of session may do, for a session named by its ID.
  readonly sessionKinds: Readonly<Record<string, (sessionID: string) => OperationCapability>>;

  // Records a live session's use outside any action, so a check leaves no noise in activity.
  readonly recordUse: (sessionID: string) => Promise<void>;
}

// Sessions on the devices feature. A stopped host answers stopped, so the transport keeps the
// session and the client retries. Any other outcome is a wiring fault, such as a policy that asks
// about a sign-in, and fails the check or throws.
export function buildSessionPort(deps: SessionDeps): SessionPort {
  return {
    check: async (token) => {
      const result = await deps.signIn.act('devices.check', { token });

      if (result.kind === 'stopped') {
        return { kind: 'stopped' };
      }

      // A token the devices input refuses, such as one over its length, belongs to no session.
      if (result.kind === 'invalid') {
        return { kind: 'refused' };
      }

      if (result.kind !== 'done') {
        return { kind: 'failed', reason: `devices.check ended ${result.kind}` };
      }

      if (result.value.kind === 'refused') {
        return result.value;
      }

      const sessionID = result.value.sessionID;

      if (result.value.isUseDue) {
        const unrecorded = await recordSessionUse(deps, token, sessionID);

        if (unrecorded !== null) {
          return unrecorded;
        }
      }

      const openCapability = deps.sessionKinds[result.value.sessionKind];

      invariant(
        openCapability !== undefined,
        `no capability is wired for ${result.value.sessionKind} sessions`,
      );

      return { kind: 'live', sessionID, capability: openCapability(sessionID) };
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
      const result = await deps.you.act('devices.sign-out', { sessionID });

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

// A use that can't be recorded answers stopped when the host has stopped, so the client keeps its
// session and the next check records the use; the write gives no error a stop alone throws, so the
// port asks the host again. Any other failure answers failed with its reason.
async function recordSessionUse(
  deps: SessionDeps,
  token: string,
  sessionID: string,
): Promise<CheckedSession | null> {
  try {
    await deps.recordUse(sessionID);

    return null;
  } catch (error) {
    const again = await deps.signIn.act('devices.check', { token });

    if (again.kind === 'stopped') {
      return { kind: 'stopped' };
    }

    const reason = error instanceof Error ? error.message : String(error);

    return { kind: 'failed', reason: `recording the session's use failed: ${reason}` };
  }
}
