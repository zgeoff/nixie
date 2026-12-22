import { join } from 'node:path';
import { sqliteWorkerEntry } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { buildModelGuest } from './build-model-guest.ts';
import { collectForbiddenInputs } from './collect-forbidden-inputs.ts';

export interface ReleaseBundle {
  readonly files: readonly string[];
  readonly forbiddenInputs: readonly string[];
}

// Bundles the nixie command, its SQLite worker and the model guest into the files the image carries,
// and names each test-only source file that reached them. The guest runs alone in each model
// sandbox, so it is a file of its own.
export async function writeReleaseBundle(outdir: string): Promise<ReleaseBundle> {
  const [command, guest] = await Promise.all([
    Bun.build({
      // Bun's bundler does not follow a Worker's URL, so the store's SQLite worker is an entry of its
      // own, which the store starts from beside the command
      entrypoints: [join(import.meta.dir, '..', 'main.ts'), sqliteWorkerEntry],
      outdir,
      naming: '[name].[ext]',
      target: 'bun',

      // a bundle cannot inline a native addon, so the image puts the ONNX runtime beside it
      external: ['onnxruntime-node'],

      // tiny-invariant drops each message in a production build, and the log reports that message
      development: true,
      metafile: true,
    }),
    buildModelGuest(outdir),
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
