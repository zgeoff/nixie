import { encodeFrame, makeFrameDecoder } from '@heynixie/wire';
import { buildModelGuestArgv } from '../host/build-model-guest-argv.ts';
import type { GuestChannel } from '../host/sandbox-model-provider.ts';
import { GUEST_FRAME_LIMIT_BYTES } from '../protocol/constants.ts';

const ENTRY_PATH = new URL('../guest/main.ts', import.meta.url).pathname;

// Starts the real guest entry as a local process, with no sandbox, as a test's stand-in for a
// sandbox's spawn. env is the environment the sandbox would give it, and cwd its working folder.
export function startProcessGuest(
  env: Readonly<Record<string, string>>,
  cwd?: string,
): Promise<GuestChannel> {
  const guest = Bun.spawn([...buildModelGuestArgv(process.execPath, ENTRY_PATH)], {
    env: { ...env },
    ...(cwd === undefined ? {} : { cwd }),
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'ignore',
  });

  return Promise.resolve({
    send: async (message) => {
      await guest.stdin.write(encodeFrame(message));
      await guest.stdin.flush();
    },
    messages: readMessages(guest.stdout),
    stop: async () => {
      guest.kill();

      await guest.exited;
    },
  });
}

async function* readMessages(output: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const decode = makeFrameDecoder(GUEST_FRAME_LIMIT_BYTES);

  for await (const chunk of output) {
    yield* decode(chunk);
  }
}
