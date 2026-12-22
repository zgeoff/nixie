import { createSandboxHarness, makeBrokerSend } from '@heynixie/model-provider';
import type { SendRequest } from '@heynixie/model-provider';
import type { PinnedImage } from '@heynixie/sandbox-imp';
import type { SecretScrub } from '@heynixie/secrets';
import { systemClock } from '@zgeoff/std';
import type { NixieModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieRuntime } from '../types.ts';
import type { NixieHostDeps } from './build-nixie.ts';
import { readTrimmedFile } from './read-trimmed-file.ts';
import { toPinnedImage } from './to-pinned-image.ts';

export interface NixieSandboxImages {
  readonly model: PinnedImage;

  // null when no code image is set, which offers the model no code tools
  readonly code: PinnedImage | null;
}

export interface NixieModelPorts {
  // Opens the one runtime that nixie's sandboxes run on, which holds each image under its name once
  // its host answers. It adds each secret it reads to the scrub.
  readonly openRuntime: (
    settings: NixieModelSettings,
    images: NixieSandboxImages,
    scrub: Pick<SecretScrub, 'add'>,
  ) => Promise<NixieRuntime>;

  // Reads the bundled program that sends each model request from its sandbox.
  readonly readGuestScript: () => Promise<Uint8Array<ArrayBuffer>>;

  // The platform's fetch, which the model's requests leave nixie through.
  readonly send: SendRequest;

  // The scrub of the host that the model goes to.
  readonly scrub: Pick<SecretScrub, 'add'>;
}

// The model as its settings name it. Each request goes out from a sandbox, and gets the provider's
// key only on its way out of nixie.
export async function openNixieModel(
  settings: NixieModelSettings,
  ports: NixieModelPorts,
): Promise<Pick<NixieHostDeps, 'model' | 'code'>> {
  const images: NixieSandboxImages = {
    model: toPinnedImage('nixie-model-guest', settings.image),
    code: settings.codeImage === null ? null : toPinnedImage('nixie-code', settings.codeImage),
  };

  // read first, so a build without it fails before nixie reaches the sandbox runtime
  const guestScript = await ports.readGuestScript();
  const runtime = await ports.openRuntime(settings, images, ports.scrub);

  // A test's clock can jump hours ahead, and a request to the provider still takes real time.
  const sending = createSandboxHarness({
    image: images.model.name,
    guestScript,
    clock: systemClock,
  });

  return {
    model: {
      bootstrap: { profile: settings.profile, contextWindow: settings.contextWindow },
      send: makeBrokerSend({
        profile: settings.profile,
        readSecret: () => readTrimmedFile(settings.keyPath),
        send: ports.send,
      }),
      harness: sending.harness,
      sandboxes: { kind: sending.kind, runtime },
    },
    ...(images.code === null ? {} : { code: { runtime, image: images.code.name } }),
  };
}
