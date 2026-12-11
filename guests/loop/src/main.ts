import { pickModelAdapter } from './adapters/pick-model-adapter';
import { pickGuestEnvironment } from './pick-guest-environment';
import { runLoopGuest } from './run-loop-guest';

// Each frame names its own base URL and stand-in, so the SDKs, which read the environment as they
// build each client, must find nothing there that changes a request.
const kept = pickGuestEnvironment(process.env);

for (const name of Object.keys(process.env)) {
  if (!Object.hasOwn(kept, name)) {
    Reflect.deleteProperty(process.env, name);
  }
}

Object.assign(process.env, kept);

const writer = Bun.stdout.writer();

await runLoopGuest({
  input: Bun.stdin.stream(),
  write: async (bytes) => {
    await writer.write(bytes);
    await writer.flush();
  },
  pickAdapter: pickModelAdapter,
});

process.exit(0);
