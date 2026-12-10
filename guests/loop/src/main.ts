import { pickModelAdapter } from './adapters/pick-model-adapter';
import { runLoopGuest } from './run-loop-guest';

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
