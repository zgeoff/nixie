import { buildImpPort, openImpRuntime } from '@heynixie/sandbox-imp';
import type { LateRuntime } from '@heynixie/sandboxes';
import type { NixieModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieRuntime } from '../types.ts';
import type { NixieSandboxImages } from './open-nixie-model.ts';
import { readMountedSecret } from './read-mounted-secret.ts';
import type { MountedFiles } from './types.ts';

type ImpdSettings = Pick<NixieModelSettings, 'impdURL' | 'impdTokenPath'>;

// The runtime on the operator's impd, which takes the images once nixie runs. While impd is down it
// is a late one, so nixie starts without it. It rejects for a setting that the operator must fix.
export async function openImpdRuntime(
  settings: ImpdSettings,
  images: NixieSandboxImages,
  mounted: MountedFiles,
): Promise<NixieRuntime> {
  const plan = { settings, images, mounted };

  const opened = await openOnce(plan);

  if (opened.kind === 'open') {
    return opened.runtime;
  }

  const late: LateRuntime = {
    reason: opened.reason,
    connect: async (signal) => {
      const again = await openOnce(plan, signal);

      if (again.kind === 'down') {
        throw new Error(again.reason);
      }

      return again.runtime;
    },
  };

  return late;
}

interface OpenPlan {
  readonly settings: ImpdSettings;
  readonly images: NixieSandboxImages;
  readonly mounted: MountedFiles;
}

// Reads the token each time, so a token the operator puts right needs no restart. The signal ends
// the open, such as when nixie stops during it.
async function openOnce(plan: OpenPlan, signal?: AbortSignal): ReturnType<typeof openImpRuntime> {
  const images = plan.images;

  const token = await readMountedSecret(plan.settings.impdTokenPath, plan.mounted);

  return openImpRuntime({
    port: buildImpPort({ url: plan.settings.impdURL, token }),
    images: [images.model, images.code, images.computer, images.render].filter(
      (image) => image !== null,
    ),
    ...(signal === undefined ? {} : { signal }),
  });
}
