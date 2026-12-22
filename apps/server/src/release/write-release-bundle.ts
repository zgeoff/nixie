import { copyFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sqliteWorkerEntry } from '@heynixie/db/database';
import type { BunPlugin } from 'bun';
import { testBuildIDs } from '../test-utils/test-build-ids';
import type { StartPreviewBuild } from './read-device-preview-build';
import { readDevicePreviewBuild } from './read-device-preview-build';

export interface ReleaseBundle {
  readonly files: readonly string[];

  readonly testBuildIDs: readonly string[];
}

// Bun's bundler leaves import.meta.dir as the bundle's own directory, and the test sandbox starts
// each guest from its source path beside the server's, so the test bundle keeps each file's own
// directory in its place.
const sourceDirPlugin: BunPlugin = {
  name: 'source-dir',
  setup: (build) => {
    build.onLoad({ filter: /\.ts$/u }, async (args) => {
      const text = await Bun.file(args.path).text();

      return {
        contents: text.replaceAll('import.meta.dir', JSON.stringify(dirname(args.path))),
        loader: 'ts',
      };
    });
  },
};

export async function writeReleaseBundle(
  outdir: string,
  isTestBuild: boolean,
  startPreviewBuild: StartPreviewBuild,
): Promise<ReleaseBundle> {
  const result = await Bun.build({
    // Bun's bundler does not follow a Worker's URL, so the SQLite worker is an entry of its own.
    entrypoints: [join(import.meta.dir, '..', 'main.ts'), sqliteWorkerEntry],
    outdir,
    naming: '[name].[ext]',
    target: 'bun',

    // a bundle cannot inline a native addon, so the image carries the package beside the bundle
    external: ['onnxruntime-node'],
    define: { NIXIE_TEST_BUILD: String(isTestBuild), NIXIE_SERVER_BUNDLE: 'true' },

    // tiny-invariant drops each message in a production build, and the log reports that message
    development: true,
    plugins: isTestBuild ? [sourceDirPlugin] : [],
  });

  // Bun.build throws on a failed build, so every result here is a success
  // The markers are single-line strings. Search each file without decoding and joining
  // the whole server bundle just to look for them.
  const buffers = await Promise.all(
    result.outputs.map(async (output) => {
      const bytes = await output.arrayBuffer();

      return Buffer.from(bytes);
    }),
  );

  const preview = await readDevicePreviewBuild(startPreviewBuild);

  const assets = ['screen.css', 'screen.js'];

  await Promise.all(assets.map((file) => copyFile(join(preview, file), join(outdir, file))));

  return {
    files: [
      ...assets,
      ...result.outputs.map((output) => output.path.slice(outdir.length + 1)),
    ].toSorted(),
    testBuildIDs: testBuildIDs.filter((id) => buffers.some((buffer) => buffer.includes(id))),
  };
}
