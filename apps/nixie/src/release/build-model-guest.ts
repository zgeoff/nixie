// Bundles the model guest into model-guest.js in outdir, the file each model sandbox runs alone.
export function buildModelGuest(outdir: string): Promise<Bun.BuildOutput> {
  const guestEntry = Bun.fileURLToPath(import.meta.resolve('@heynixie/model-provider/guest-main'));

  return Bun.build({
    entrypoints: [guestEntry],
    outdir,
    naming: 'model-guest.[ext]',
    target: 'bun',

    // tiny-invariant drops each message in a production build
    development: true,
    metafile: true,
  });
}
