import { runRenderGuest } from './render/run-render-guest';

// A picture can fill the stdout pipe. Keep one writer so a partial write resumes at the next byte.
const writer = Bun.stdout.writer();

await runRenderGuest({
  input: Bun.stdin.stream(),
  write: async (bytes) => {
    await writer.write(bytes);
    await writer.flush();
  },
});
