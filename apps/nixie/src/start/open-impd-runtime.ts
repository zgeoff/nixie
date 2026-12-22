import type { SandboxRuntime } from '@heynixie/sandbox';
import { buildImpPort, startImpRuntime } from '@heynixie/sandbox-imp';
import type { NixieModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieSandboxImages } from './open-nixie-model.ts';
import { readTrimmedFile } from './read-trimmed-file.ts';

// The runtime on the operator's impd, which holds both images from here on.
export async function openImpdRuntime(
  settings: NixieModelSettings,
  images: NixieSandboxImages,
): Promise<SandboxRuntime> {
  const token = await readTrimmedFile(settings.impdTokenPath);

  return startImpRuntime({
    port: buildImpPort({ url: settings.impdURL, token }),
    images: images.code === null ? [images.model] : [images.model, images.code],
  });
}
