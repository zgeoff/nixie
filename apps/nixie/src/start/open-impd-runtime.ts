import { buildImpPort, openImpRuntime } from '@heynixie/sandbox-imp';
import type { LateRuntime } from '@heynixie/sandboxes';
import type { NixieModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieRuntime } from '../types.ts';
import type { NixieSandboxImages } from './open-nixie-model.ts';
import { readMountedSecret } from './read-mounted-secret.ts';

type ImpdSettings = Pick<NixieModelSettings, 'impdURL' | 'impdTokenPath'>;

// Long enough for impd to refuse a wrong image. A pull that takes longer goes on while nixie runs.
const START_ADD_LIMIT_MS = 30_000;

// Longer than impd takes to pull an image, and short enough that a connection that died without a
// word is tried again. impd's own client waits for hours.
const LATE_ADD_LIMIT_MS = 60 * 60_000;

// The runtime on the operator's impd, which holds both images from here on. While impd is down it is
// a late one, so nixie starts without it. It rejects for a setting that the operator must fix.
export async function openImpdRuntime(
  settings: ImpdSettings,
  images: NixieSandboxImages,
  mountedSecrets: Set<string>,
): Promise<NixieRuntime> {
  const plan = { settings, images, mountedSecrets };

  const opened = await openOnce(plan, { imageAddLimitMs: START_ADD_LIMIT_MS });

  if (opened.kind === 'open') {
    return opened.runtime;
  }

  const late: LateRuntime = {
    reason: opened.reason,
    connect: async (signal) => {
      const again = await openOnce(plan, { imageAddLimitMs: LATE_ADD_LIMIT_MS, signal });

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
  readonly mountedSecrets: Set<string>;
}

interface OpenLimits {
  readonly imageAddLimitMs: number;

  // Ends the open, such as when nixie stops during it.
  readonly signal?: AbortSignal;
}

// Reads the token each time, so a token the operator puts right needs no restart.
async function openOnce(plan: OpenPlan, limits: OpenLimits): ReturnType<typeof openImpRuntime> {
  const images = plan.images;

  const token = await readMountedSecret(plan.settings.impdTokenPath, plan.mountedSecrets);

  return openImpRuntime({
    port: buildImpPort({ url: plan.settings.impdURL, token }),
    images: images.code === null ? [images.model] : [images.model, images.code],
    ...limits,
  });
}
