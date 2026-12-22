import { buildImpPort, openImpRuntime } from '@heynixie/sandbox-imp';
import type { LateRuntime } from '@heynixie/sandboxes';
import type { SecretScrub } from '@heynixie/secrets';
import type { NixieModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieRuntime } from '../types.ts';
import type { NixieSandboxImages } from './open-nixie-model.ts';
import { readTrimmedFile } from './read-trimmed-file.ts';

type ImpdSettings = Pick<NixieModelSettings, 'impdURL' | 'impdTokenPath'>;

// Long enough for impd to refuse a wrong image. A pull that takes longer goes on while nixie runs.
const START_ADD_LIMIT_MS = 30_000;

// The runtime on the operator's impd, which holds both images from here on. While impd is down it is
// a late one, so nixie starts without it. It rejects for a setting that the operator must fix. The
// scrub gets each token it reads, because an error of impd can quote it.
export async function openImpdRuntime(
  settings: ImpdSettings,
  images: NixieSandboxImages,
  scrub: Pick<SecretScrub, 'add'>,
): Promise<NixieRuntime> {
  const plan = { settings, images, scrub };

  const opened = await openOnce(plan, { imageAddLimitMs: START_ADD_LIMIT_MS });

  if (opened.kind === 'open') {
    return opened.runtime;
  }

  const late: LateRuntime = {
    reason: opened.reason,
    connect: async (signal) => {
      const again = await openOnce(plan, { signal });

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
  readonly scrub: Pick<SecretScrub, 'add'>;
}

// Reads the token each time, so a token the operator puts right needs no restart.
async function openOnce(
  plan: OpenPlan,
  limits: { readonly imageAddLimitMs: number } | { readonly signal: AbortSignal },
): ReturnType<typeof openImpRuntime> {
  const images = plan.images;

  const token = await readTrimmedFile(plan.settings.impdTokenPath);

  plan.scrub.add(token);

  return openImpRuntime({
    port: buildImpPort({ url: plan.settings.impdURL, token }),
    images: images.code === null ? [images.model] : [images.model, images.code],
    ...limits,
  });
}
