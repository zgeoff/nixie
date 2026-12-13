import { dirname, join } from 'node:path';
import type { RenderFile } from '@heynixie/wire/render';

// Both bundles define this so neither carries the in-process test builder.
declare const NIXIE_SERVER_BUNDLE: boolean;

// Both bundles carry the assets beside main.js. The preview image runs from source and puts
// them beside this module. In-process tests use the bundle their preload already built.
export async function readDevicePreviewAssets(): Promise<readonly RenderFile[]> {
  const directory = await readAssetDirectory();

  return Promise.all([
    readAsset(directory, 'screen.js', 'text/javascript'),
    readAsset(directory, 'screen.css', 'text/css'),
  ]);
}

async function readAssetDirectory(): Promise<string> {
  // The test bundler rewrites import.meta.dir to the source folder. Its path still names main.js.
  const directory = dirname(import.meta.path);

  if (
    typeof NIXIE_SERVER_BUNDLE !== 'boolean' &&
    !(await Bun.file(join(directory, 'screen.js')).exists())
  ) {
    const bundles = await import('../test-utils/read-test-bundle');
    const bundle = await bundles.readTestBundle(true);

    return dirname(bundle.entry);
  }

  return directory;
}

async function readAsset(directory: string, path: string, mediaType: string): Promise<RenderFile> {
  const bytes = await Bun.file(join(directory, path)).bytes();

  return { path, mediaType, base64: Buffer.from(bytes).toString('base64') };
}
