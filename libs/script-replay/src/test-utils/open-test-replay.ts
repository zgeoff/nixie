import { makeReplay } from '../make-replay.ts';
import type { Replay } from '../types.ts';

// The real replay in the test's own process, with no sandbox around it.
export async function openTestReplay(): Promise<Replay> {
  const path = Bun.resolveSync('quickjs-wasi/quickjs.wasm', import.meta.dir);

  const bytes = await Bun.file(path).bytes();
  const engine = await WebAssembly.compile(bytes);

  return makeReplay(engine, { now: () => performance.now() });
}
