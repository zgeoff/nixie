import { encodeFrame, makeFrameDecoder } from '@heynixie/wire';
import { HOST_FRAME_LIMIT_BYTES } from '../protocol/constants.ts';
import { pickGuestEnvironment } from './pick-guest-environment.ts';
import { runModelGuest } from './run-model-guest.ts';

// The guest's entry in the sandbox: framed JSON on stdin and stdout, and the network only through
// the sandbox's broker. Each request names its own base URL, so the provider package must find
// nothing in the environment that changes a request.
const kept = pickGuestEnvironment(process.env);

for (const name of Object.keys(process.env)) {
  if (!Object.hasOwn(kept, name)) {
    Reflect.deleteProperty(process.env, name);
  }
}

Object.assign(process.env, kept);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const writer = Bun.stdout.writer();

async function* readHostFrames(): AsyncGenerator {
  const decode = makeFrameDecoder(HOST_FRAME_LIMIT_BYTES);

  for await (const chunk of Bun.stdin.stream()) {
    for (const message of decode(chunk)) {
      yield parseJSON(decoder.decode(message));
    }
  }
}

function parseJSON(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return null;
  }
}

await runModelGuest({
  frames: readHostFrames(),
  write: async (frame) => {
    const message = encoder.encode(JSON.stringify(frame));

    await writer.write(encodeFrame(message));
    await writer.flush();
  },
  send: (url, init) => fetch(url, init),
});

process.exit(0);
