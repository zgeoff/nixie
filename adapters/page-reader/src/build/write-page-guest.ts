import { PAGE_GUEST_FILE } from '../constants.ts';

// Bundles the program into one file in outdir, which the sandbox runs alone.
export function writePageGuest(outdir: string): Promise<Bun.BuildOutput> {
  return Bun.build({
    entrypoints: [Bun.fileURLToPath(new URL('../guest/main.ts', import.meta.url))],
    outdir,
    naming: PAGE_GUEST_FILE,
    target: 'bun',

    // tiny-invariant drops each message in a production build
    development: true,
    metafile: true,
  });
}
