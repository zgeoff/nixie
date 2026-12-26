import { writePageGuest } from '@heynixie/page-reader/write-guest';
import { scriptCheckEntry } from '@heynixie/script-process';
import { writeScriptGuest } from '@heynixie/script-process/write-guest';
import { sqliteWorkerEntry } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { buildModelGuest } from './build-model-guest.ts';
import { collectForbiddenInputs } from './collect-forbidden-inputs.ts';
import { writeParserBinding } from './write-parser-binding.ts';

export interface ReleaseBundle {
  readonly files: readonly string[];
  readonly forbiddenInputs: readonly string[];
}

// Bundles the nixie command, its SQLite worker and its sandbox programs into the files the image
// carries, and names each test-only source file that reached them. Each sandbox runs its program
// alone, so each is a file of its own.
export async function writeReleaseBundle(outdir: string, command: string): Promise<ReleaseBundle> {
  const [main, guest, scriptGuest, pageGuest] = await Promise.all([
    Bun.build({
      // Bun's bundler does not follow a Worker's URL, so the store's SQLite worker is an entry of its
      // own, which the store starts from beside the command. So is the program that reads a script
      entrypoints: [command, sqliteWorkerEntry, scriptCheckEntry],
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
    writeScriptGuest(outdir),
    writePageGuest(outdir),
    writeParserBinding(outdir),
  ]);

  invariant(
    main.metafile && guest.metafile && scriptGuest.metafile && pageGuest.metafile,
    'bun build returned no metafile',
  );

  return {
    files: [...main.outputs, ...guest.outputs, ...scriptGuest.outputs, ...pageGuest.outputs]
      .map((output) => output.path.slice(outdir.length + 1))
      .toSorted(),
    forbiddenInputs: collectForbiddenInputs([
      ...Object.keys(main.metafile.inputs),
      ...Object.keys(guest.metafile.inputs),
      ...Object.keys(scriptGuest.metafile.inputs),
      ...Object.keys(pageGuest.metafile.inputs),
    ]),
  };
}
