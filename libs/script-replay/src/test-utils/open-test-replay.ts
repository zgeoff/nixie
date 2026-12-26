import { makeReplay } from '../make-replay.ts';
import type { Replay } from '../types.ts';

// The engine that every replay of the test process shares. Each replay runs in an instance of its
// own, and a new engine would compile its code again.
let compiling: Promise<WebAssembly.Module> | null = null;

// The real replay in the test's own process, with no sandbox around it.
export async function openTestReplay(): Promise<Replay> {
  compiling ??= compileEngine();

  const engine = await compiling;

  return makeReplay(engine, { now: () => performance.now() });
}

async function compileEngine(): Promise<WebAssembly.Module> {
  const path = Bun.resolveSync('quickjs-wasi/quickjs.wasm', import.meta.dir);

  const bytes = await Bun.file(path).bytes();

  return WebAssembly.compile(bytes);
}
