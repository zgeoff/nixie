import { SCRIPT_GUEST_FILE } from '../constants.ts';

// Bundles the program into one file in outdir, with the engine in it, which the sandbox runs alone.
export async function writeScriptGuest(outdir: string): Promise<Bun.BuildOutput> {
  const enginePath = Bun.fileURLToPath(import.meta.resolve('quickjs-wasi/quickjs.wasm'));

  const engine = await Bun.file(enginePath).bytes();

  return Bun.build({
    entrypoints: [Bun.fileURLToPath(new URL('../guest/main.ts', import.meta.url))],
    outdir,
    naming: SCRIPT_GUEST_FILE,
    target: 'bun',
    define: { SCRIPT_ENGINE_BASE64: JSON.stringify(engine.toBase64()) },

    // tiny-invariant drops each message in a production build
    development: true,
    metafile: true,
  });
}
