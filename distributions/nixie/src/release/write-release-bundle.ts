import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { collectForbiddenInputs } from './collect-forbidden-inputs.ts';

export interface ReleaseBundle {
  readonly files: readonly string[];
  readonly forbiddenInputs: readonly string[];
}

// Bundles the nixie command into the files the image carries, and names each test-only source file
// that reached them.
export async function writeReleaseBundle(outdir: string): Promise<ReleaseBundle> {
  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, '..', 'main.ts')],
    outdir,
    naming: '[name].[ext]',
    target: 'bun',

    // a bundle cannot inline a native addon, so the image puts the ONNX runtime beside it
    external: ['onnxruntime-node'],
    metafile: true,
  });

  invariant(result.metafile, 'bun build returned no metafile');

  return {
    files: result.outputs.map((output) => output.path.slice(outdir.length + 1)).toSorted(),
    forbiddenInputs: collectForbiddenInputs(Object.keys(result.metafile.inputs)),
  };
}
