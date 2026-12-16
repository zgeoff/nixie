import type { GuestChannel } from '@heynixie/model-provider';
import { GUEST_FRAME_LIMIT_BYTES, buildModelGuestArgv } from '@heynixie/model-provider';
import type { Sandbox, SandboxAdapter, SandboxLimits } from '@heynixie/sandbox';
import type { Clock } from '@zgeoff/std';

export interface ModelSandboxesPlan {
  readonly sandboxes: SandboxAdapter;

  // a pinned image with Bun on its PATH
  readonly image: string;

  // the bundled guest entry of the provider package
  readonly guestScript: Uint8Array<ArrayBuffer>;

  readonly clock: Clock;

  // how long a session's sandbox stays up with no guest running in it
  readonly idleMs: number;
}

export interface ModelSandboxes {
  // how many sandboxes a crashed host had left, which the start removed
  readonly removedAtStart: number;

  readonly startGuest: (sessionID: string) => Promise<GuestChannel>;
  readonly endSession: (sessionID: string) => Promise<void>;
  readonly stop: () => Promise<void>;
}

// Every model sandbox has this owner, so a restarted host removes the ones a crash left.
export const MODEL_GUEST_OWNER = 'model-guest';

interface SessionSandbox {
  readonly sandbox: Promise<Sandbox>;
  running: number;
  cancelIdle: (() => void) | null;
}

interface Holder {
  readonly plan: ModelSandboxesPlan;
  readonly sessions: Map<string, SessionSandbox>;
}

// Each session's model guests share one sandbox, with no network but its tool route to the model
// broker, and each request runs in a fresh guest process. The sandbox goes at the session's end,
// after it idles, or, after a crash, at the next start.
export async function startModelSandboxes(plan: ModelSandboxesPlan): Promise<ModelSandboxes> {
  const removedAtStart = await plan.sandboxes.removeOwned(MODEL_GUEST_OWNER);

  const holder: Holder = { plan, sessions: new Map() };

  return {
    removedAtStart,
    startGuest: (sessionID) => startSessionGuest(holder, sessionID),
    endSession: async (sessionID) => {
      const held = holder.sessions.get(sessionID);

      if (held !== undefined) {
        await removeSessionSandbox(holder, sessionID, held);
      }
    },
    stop: async () => {
      const entries = [...holder.sessions.entries()];

      await Promise.all(entries.map(([id, held]) => removeSessionSandbox(holder, id, held)));
    },
  };
}

const GUEST_PATH = '/tmp/model-guest.js';

async function startSessionGuest(holder: Holder, sessionID: string): Promise<GuestChannel> {
  const held = holder.sessions.get(sessionID) ?? openSessionSandbox(holder, sessionID);

  held.cancelIdle?.();
  held.cancelIdle = null;
  held.running += 1;

  try {
    const sandbox = await held.sandbox;

    const stream = await sandbox.spawn({
      argv: buildModelGuestArgv('bun', GUEST_PATH),
      env: { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/tmp' },
      maxMessageBytes: GUEST_FRAME_LIMIT_BYTES,
    });

    const stopping: { done: Promise<void> | null } = { done: null };

    return {
      send: stream.send,
      messages: stream.messages,
      stop: () => {
        stopping.done ??= stopSessionGuest(holder, sessionID, held, stream.stop);

        return stopping.done;
      },
    };
  } catch (error) {
    held.running -= 1;

    // a sandbox that starts no guest is broken or gone, so the next request gets a new one
    await removeSessionSandbox(holder, sessionID, held);

    throw error;
  }
}

function openSessionSandbox(holder: Holder, sessionID: string): SessionSandbox {
  const held: SessionSandbox = {
    sandbox: createSessionSandbox(holder.plan),
    running: 0,
    cancelIdle: null,
  };

  holder.sessions.set(sessionID, held);

  return held;
}

const LIMITS: SandboxLimits = { vcpus: 1, memoryMiB: 512, diskMiB: 1024 };

async function createSessionSandbox(plan: ModelSandboxesPlan): Promise<Sandbox> {
  const sandbox = await plan.sandboxes.create({
    image: plan.image,
    owner: MODEL_GUEST_OWNER,
    limits: LIMITS,
    toolRoute: true,
  });

  try {
    await sandbox.copyIn([{ path: GUEST_PATH, content: plan.guestScript }]);
  } catch (error) {
    await sandbox.destroy();

    throw error;
  }

  return sandbox;
}

async function stopSessionGuest(
  holder: Holder,
  sessionID: string,
  held: SessionSandbox,
  stopStream: () => Promise<unknown>,
): Promise<void> {
  try {
    await stopStream();
  } finally {
    held.running -= 1;
  }

  if (held.running > 0 || holder.sessions.get(sessionID) !== held) {
    return;
  }

  held.cancelIdle = holder.plan.clock.schedule(() => {
    void removeSessionSandbox(holder, sessionID, held);
  }, holder.plan.idleMs);
}

async function removeSessionSandbox(
  holder: Holder,
  sessionID: string,
  held: SessionSandbox,
): Promise<void> {
  if (holder.sessions.get(sessionID) === held) {
    holder.sessions.delete(sessionID);
  }

  held.cancelIdle?.();
  held.cancelIdle = null;

  const sandbox = await readCreatedSandbox(held);

  await sandbox?.destroy();
}

// A sandbox whose creation failed has nothing to destroy, and its request already failed.
async function readCreatedSandbox(held: SessionSandbox): Promise<Sandbox | null> {
  try {
    return await held.sandbox;
  } catch {
    return null;
  }
}
