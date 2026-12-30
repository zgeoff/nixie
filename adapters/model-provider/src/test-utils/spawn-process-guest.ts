import { encodeFrame, makeFrameDecoder } from '@heynixie/wire';
import { MODEL_GUEST_LIMITS } from '../constants.ts';
import { buildModelGuestArgv } from '../host/build-model-guest-argv.ts';
import type { GuestChannel } from '../host/sandbox-model-provider.ts';
import { GUEST_FRAME_LIMIT_BYTES } from '../protocol/constants.ts';

export interface ProcessGuest {
  readonly channel: GuestChannel;

  // kills the process as a crash would, with no stop
  readonly kill: () => void;
  readonly exited: Promise<number>;
}

export interface ProcessGuestPlan {
  // the environment the sandbox would give the guest
  readonly env: Readonly<Record<string, string>>;

  // the guest's working folder
  readonly cwd?: string;

  // the file the process runs, such as the compiled guest a release carries; the source entry when
  // unset
  readonly entryPath?: string;
}

const ENTRY_PATH = new URL('../guest/main.ts', import.meta.url).pathname;

// Starts the real guest as a local process, with no sandbox, as a test's stand-in for a sandbox's
// spawn.
export function spawnProcessGuest(plan: ProcessGuestPlan): ProcessGuest {
  const entryPath = plan.entryPath ?? ENTRY_PATH;

  const guest = Bun.spawn([...buildModelGuestArgv(process.execPath, entryPath)], {
    env: { ...plan.env },
    ...(plan.cwd === undefined ? {} : { cwd: plan.cwd }),
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'ignore',
  });

  return {
    channel: {
      send: async (message) => {
        await guest.stdin.write(encodeFrame(message));
        await guest.stdin.flush();
      },
      messages: readMessages(guest.stdout),
      stop: async () => {
        guest.kill();

        await guest.exited;
      },

      // no sandbox holds the process, so nothing counts its kills
      memory: {
        limitMiB: MODEL_GUEST_LIMITS.memoryMiB,
        killsBefore: Promise.resolve({ kind: 'unsupported' }),
        readKills: () => Promise.resolve({ kind: 'unsupported' }),
      },
    },
    kill: () => {
      guest.kill('SIGKILL');
    },
    exited: guest.exited,
  };
}

async function* readMessages(output: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const decode = makeFrameDecoder(GUEST_FRAME_LIMIT_BYTES);

  for await (const chunk of output) {
    yield* decode(chunk);
  }
}
