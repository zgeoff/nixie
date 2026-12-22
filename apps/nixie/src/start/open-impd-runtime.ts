import { buildImpPort, openImpRuntime } from '@heynixie/sandbox-imp';
import type { LateRuntime } from '@heynixie/sandboxes';
import type { NixieModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieRuntime } from '../types.ts';
import type { NixieSandboxImages } from './open-nixie-model.ts';
import { readTrimmedFile } from './read-trimmed-file.ts';

type ImpdSettings = Pick<NixieModelSettings, 'impdURL' | 'impdTokenPath'>;

// The runtime on the operator's impd, which holds both images from here on. While impd is down it is
// a late one, so nixie starts without it. It rejects for a setting that the operator must fix.
export async function openImpdRuntime(
  settings: ImpdSettings,
  images: NixieSandboxImages,
): Promise<NixieRuntime> {
  const opened = await openOnce(settings, images);

  if (opened.kind === 'open') {
    return opened.runtime;
  }

  const late: LateRuntime = {
    reason: opened.reason,
    connect: async (signal) => {
      const again = await openOnce(settings, images, signal);

      if (again.kind === 'down') {
        throw new Error(again.reason);
      }

      return again.runtime;
    },
  };

  return late;
}

// Reads the token each time, so a token the operator puts right needs no restart.
async function openOnce(
  settings: ImpdSettings,
  images: NixieSandboxImages,
  signal?: AbortSignal,
): ReturnType<typeof openImpRuntime> {
  const token = await readTrimmedFile(settings.impdTokenPath);

  return openImpRuntime({
    port: buildImpPort({ url: settings.impdURL, token }),
    images: images.code === null ? [images.model] : [images.model, images.code],
    ...(signal === undefined ? {} : { signal }),
  });
}
