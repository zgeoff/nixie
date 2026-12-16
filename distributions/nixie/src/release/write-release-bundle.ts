import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { collectForbiddenInputs } from './collect-forbidden-inputs.ts';

export interface ReleaseBundle {
  readonly files: readonly string[];
  readonly forbiddenInputs: readonly string[];
}

// Bundles the nixie command and the model guest into the files the image carries, and names each
// test-only source file that reached them. The guest runs alone in each model sandbox, so it is a
// file of its own.
export async function writeReleaseBundle(outdir: string): Promise<ReleaseBundle> {
  const guestEntry = Bun.fileURLToPath(import.meta.resolve('@heynixie/model-provider/guest-main'));

  const [command, guest] = await Promise.all([
    Bun.build({
      entrypoints: [join(import.meta.dir, '..', 'main.ts')],
      outdir,
      naming: '[name].[ext]',
      target: 'bun',

      // a bundle cannot inline a native addon, so the image puts the ONNX runtime beside it
      external: ['onnxruntime-node'],
      metafile: true,
    }),
    Bun.build({
      entrypoints: [guestEntry],
      outdir,
      naming: 'model-guest.[ext]',
      target: 'bun',
      metafile: true,
    }),
  ]);

  invariant(command.metafile && guest.metafile, 'bun build returned no metafile');

  return {
    files: [...command.outputs, ...guest.outputs]
      .map((output) => output.path.slice(outdir.length + 1))
      .toSorted(),
    forbiddenInputs: collectForbiddenInputs([
      ...Object.keys(command.metafile.inputs),
      ...Object.keys(guest.metafile.inputs),
    ]),
  };
}
