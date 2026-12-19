// The engine that @heynixie/replay depends on, compiled.
export async function loadEngine(): Promise<WebAssembly.Module> {
  const replayPath = Bun.resolveSync('@heynixie/replay', import.meta.dir);
  const enginePath = Bun.resolveSync('quickjs-wasi/quickjs.wasm', replayPath);

  const bytes = await Bun.file(enginePath).bytes();

  return WebAssembly.compile(bytes);
}
