import type { GuestChannel } from '@heynixie/model-provider';
import { GUEST_FRAME_LIMIT_BYTES, buildModelGuestArgv } from '@heynixie/model-provider';
import type { Sandbox, SandboxAdapter, SandboxLimits } from '@heynixie/sandbox';
import { STOP_GRACE_MS } from '@heynixie/sandbox';
import type { Clock } from '@zgeoff/std';

export interface ModelSandboxFailure {
  readonly sessionID: string;
  readonly action: 'destroy' | 'stop';
  readonly error: unknown;
}

export interface ModelSandboxesPlan {
  readonly sandboxes: SandboxAdapter;

  // a pinned image with Bun on its PATH
  readonly image: string;

  // the bundled guest entry of the provider package
  readonly guestScript: Uint8Array<ArrayBuffer>;

  readonly clock: Clock;

  // how long a session's sandbox stays up with no guest running in it
  readonly idleMs: number;

  // a failure that no request waits on, such as a destroy at idle, for the host's log
  readonly onFailure: (failure: ModelSandboxFailure) => void;
}

export interface ModelSandboxes {
  readonly startGuest: (sessionID: string) => Promise<GuestChannel>;
  readonly endSession: (sessionID: string) => Promise<void>;
  readonly stop: () => Promise<void>;
}

interface SessionSandbox {
  readonly sandbox: Promise<Sandbox>;
  running: number;
  cancelIdle: (() => void) | null;
}

interface Holder {
  readonly plan: ModelSandboxesPlan;
  readonly sessions: Map<string, SessionSandbox>;

  // destroys under way for sandboxes already gone from sessions, which a stop still waits for
  readonly removals: Set<Promise<void>>;
  isStopped: boolean;
}

// Each session's model guests share one sandbox, with no network but its tool route to the model
// broker, and each request runs in a fresh guest process. The sandbox goes at the session's end,
// after it idles, or, after a crash, when the host next claims its sandboxes.
export function startModelSandboxes(plan: ModelSandboxesPlan): ModelSandboxes {
  const holder: Holder = { plan, sessions: new Map(), removals: new Set(), isStopped: false };

  return {
    startGuest: (sessionID) => startSessionGuest(holder, sessionID),
    endSession: async (sessionID) => {
      const held = holder.sessions.get(sessionID);

      if (held !== undefined) {
        await removeSessionSandbox(holder, sessionID, held);
      }
    },
    stop: async () => {
      holder.isStopped = true;

      const entries = [...holder.sessions.entries()];

      await Promise.all(entries.map(([id, held]) => removeSessionSandbox(holder, id, held)));

      // their own callers report how they end
      await Promise.allSettled(holder.removals);
    },
  };
}

const GUEST_PATH = '/tmp/model-guest.js';

// v1 gave each read of the kill count this long
const MEMORY_READ_MS = 2000;
const LIMITS: SandboxLimits = { vcpus: 1, memoryMiB: 512, diskMiB: 1024 };

async function startSessionGuest(holder: Holder, sessionID: string): Promise<GuestChannel> {
  if (holder.isStopped) {
    throw new Error('the model sandboxes are stopped, so no guest starts');
  }

  const held = holder.sessions.get(sessionID) ?? openSessionSandbox(holder, sessionID);

  held.cancelIdle?.();
  held.cancelIdle = null;
  held.running += 1;

  try {
    const sandbox = await held.sandbox;

    // the count from before the guest, read beside its start so no request waits on it
    const killsBefore = sandbox.readMemoryKills(AbortSignal.timeout(MEMORY_READ_MS));

    const stream = await sandbox.spawn({
      argv: buildModelGuestArgv('bun', GUEST_PATH),
      env: { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/tmp' },
      maxMessageBytes: GUEST_FRAME_LIMIT_BYTES,
    });

    const stopping: { done: Promise<void> | null } = { done: null };

    return {
      send: stream.send,
      messages: stream.messages,
      memory: {
        limitMiB: LIMITS.memoryMiB,
        killsBefore,
        readKills: sandbox.readMemoryKills,
      },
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
    sandbox: createSessionSandbox(holder, sessionID),
    running: 0,
    cancelIdle: null,
  };

  holder.sessions.set(sessionID, held);

  return held;
}

// Every model sandbox has this owner, which the host's sandboxes extend with its installation, so a
// restarted host removes the ones its crash left and no other host's.
export const MODEL_GUEST_OWNER = 'model-guest';

// The longest a request waits for its session's sandbox, as long as the sandboxes service waits.
const CREATE_WAIT_MS = 120_000;

// Rejects at the limit, so a removal that waits for the sandbox never waits on a stuck runtime.
async function createSessionSandbox(holder: Holder, sessionID: string): Promise<Sandbox> {
  const plan = holder.plan;

  const creating = plan.sandboxes.create({
    image: plan.image,
    owner: MODEL_GUEST_OWNER,
    limits: LIMITS,
    toolRoute: true,
  });

  const waited = new AbortController();

  try {
    const ready = await Promise.race([
      writeGuestScript(creating, plan.guestScript, waited.signal),
      plan.clock.sleep(CREATE_WAIT_MS, waited.signal).then(() => null),
    ]);

    if (ready !== null) {
      return ready;
    }
  } finally {
    waited.abort();
  }

  void removeLateSandbox(holder, sessionID, creating);
  throw new Error(`the model sandbox was not ready within ${String(CREATE_WAIT_MS)} ms`);
}

async function writeGuestScript(
  creating: Promise<Sandbox>,
  guestScript: Uint8Array<ArrayBuffer>,
  signal: AbortSignal,
): Promise<Sandbox> {
  const sandbox = await creating;

  // The request gave up on it, so it is destroyed as it is.
  if (signal.aborted) {
    return sandbox;
  }

  try {
    await sandbox.copyIn([{ path: GUEST_PATH, content: guestScript }]);
  } catch (error) {
    await sandbox.destroy();

    throw error;
  }

  return sandbox;
}

// Destroys a sandbox that no request waits for any more, if it ever arrives. A stop waits for the
// destroy and never for the arrival, and the host's next start removes one that arrives after it.
async function removeLateSandbox(
  holder: Holder,
  sessionID: string,
  creating: Promise<Sandbox>,
): Promise<void> {
  const [created] = await Promise.allSettled([creating]);

  if (created.status === 'rejected') {
    return;
  }

  const removal = created.value.destroy();

  holder.removals.add(removal);

  try {
    await removal;
  } catch (error) {
    holder.plan.onFailure({ sessionID, action: 'destroy', error });
  } finally {
    holder.removals.delete(removal);
  }
}

// A stop ends the guest's process group within the runtime's grace, so a stop that outlasts this has
// lost the runtime, and the guest no longer holds the sandbox.
const STOP_WAIT_MS = STOP_GRACE_MS + 10_000;

async function stopSessionGuest(
  holder: Holder,
  sessionID: string,
  held: SessionSandbox,
  stopStream: () => Promise<unknown>,
): Promise<void> {
  const waited = new AbortController();

  try {
    const outcome = await Promise.race([
      stopStream().then(() => 'stopped' as const),
      holder.plan.clock.sleep(STOP_WAIT_MS, waited.signal).then(() => 'late' as const),
    ]);

    if (outcome === 'late') {
      const error = new Error(`the guest did not stop within ${String(STOP_WAIT_MS)} ms`);

      holder.plan.onFailure({ sessionID, action: 'stop', error });
    }
  } catch (error) {
    holder.plan.onFailure({ sessionID, action: 'stop', error });
  } finally {
    waited.abort();

    held.running -= 1;
  }

  if (held.running > 0 || holder.sessions.get(sessionID) !== held) {
    return;
  }

  held.cancelIdle = holder.plan.clock.schedule(() => {
    void removeIdleSandbox(holder, sessionID, held);
  }, holder.plan.idleMs);
}

// No request waits on an idle sandbox, so a failed destroy goes to the host's log, and the next
// start removes what it left.
async function removeIdleSandbox(
  holder: Holder,
  sessionID: string,
  held: SessionSandbox,
): Promise<void> {
  try {
    await removeSessionSandbox(holder, sessionID, held);
  } catch (error) {
    holder.plan.onFailure({ sessionID, action: 'destroy', error });
  }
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

  const removal = destroyCreatedSandbox(held);

  holder.removals.add(removal);

  try {
    await removal;
  } finally {
    holder.removals.delete(removal);
  }
}

async function destroyCreatedSandbox(held: SessionSandbox): Promise<void> {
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
