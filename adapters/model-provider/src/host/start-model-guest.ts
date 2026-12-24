import type { ExecStream, Guest } from '@heynixie/sandbox';
import type { Clock } from '@zgeoff/std';
import { MODEL_GUEST_LIMITS, MODEL_GUEST_PATH } from '../constants.ts';
import { GUEST_FRAME_LIMIT_BYTES } from '../protocol/constants.ts';
import { buildModelGuestArgv } from './build-model-guest-argv.ts';
import type { GuestChannel } from './sandbox-model-provider.ts';

export interface ModelGuestPlan {
  readonly clock: Clock;

  // Puts the guest script in the sandbox, unless it is there.
  readonly writeScript: () => Promise<void>;
}

// As long as the sandboxes service waits for its runtime.
const START_WAIT_MS = 120_000;

// Starts a fresh guest process in the sandbox, or rejects at the limit, so a sandbox that stopped
// working holds no request up. One that starts after the limit is stopped.
export async function startModelGuest(guest: Guest, plan: ModelGuestPlan): Promise<GuestChannel> {
  const waited = new AbortController();

  const starting = startStream(guest, plan.writeScript);

  const started = await Promise.race([starting, waitForLimit(plan.clock, waited.signal)]).finally(
    () => {
      waited.abort();
    },
  );

  if (started === null) {
    void stopLate(starting);
    throw new Error(`the sandbox started no guest within ${String(START_WAIT_MS)} ms`);
  }

  return {
    send: started.stream.send,
    messages: started.stream.messages,
    stop: started.stream.stop,
    memory: {
      limitMiB: MODEL_GUEST_LIMITS.memoryMiB,
      killsBefore: started.killsBefore,
      readKills: guest.readMemoryKills,
    },
  };
}

interface StartedStream {
  readonly stream: ExecStream;
  readonly killsBefore: ReturnType<Guest['readMemoryKills']>;
}

// How long each read of the kill count may take.
const MEMORY_READ_MS = 2000;

async function startStream(guest: Guest, writeScript: () => Promise<void>): Promise<StartedStream> {
  await writeScript();

  // The count from before the guest, read beside its start so no request waits on it.
  const killsBefore = guest.readMemoryKills(AbortSignal.timeout(MEMORY_READ_MS));

  const stream = await guest.spawn({
    argv: buildModelGuestArgv('bun', MODEL_GUEST_PATH),
    env: { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/tmp' },
    maxMessageBytes: GUEST_FRAME_LIMIT_BYTES,
  });

  return { stream, killsBefore };
}

async function waitForLimit(clock: Clock, signal: AbortSignal): Promise<null> {
  await clock.sleep(START_WAIT_MS, signal);

  return null;
}

async function stopLate(starting: Promise<StartedStream>): Promise<void> {
  try {
    const late = await starting;

    await late.stream.stop();
  } catch {
    // The request has failed already, and its sandbox was given up.
  }
}
