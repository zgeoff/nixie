// Bundles the guest into guest.js, and the program that runs a command in its network namespace into
// bridge.js. The image installs the browser library, which finds files of its own beside it, so the
// bundle leaves it out.
export async function writeComputerGuest(outdir: string): Promise<Bun.BuildOutput[]> {
  const guest = await buildProgram('../main.ts', { outdir, naming: 'guest.js' });
  const bridge = await buildProgram('../shell/bridge-main.ts', { outdir, naming: 'bridge.js' });

  return [guest, bridge];
}

interface ProgramOutput {
  readonly outdir: string;
  readonly naming: string;
}

function buildProgram(entry: string, output: ProgramOutput): Promise<Bun.BuildOutput> {
  return Bun.build({
    ...output,
    entrypoints: [Bun.fileURLToPath(new URL(entry, import.meta.url))],
    target: 'bun',
    external: ['playwright-core'],

    // tiny-invariant drops each message in a production build
    development: true,
    metafile: true,
  });
}
