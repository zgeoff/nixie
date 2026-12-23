import { createDeploymentProvider, createSandboxHarness } from '@heynixie/model-provider';
import type { PinnedImage } from '@heynixie/sandbox-imp';
import { systemClock } from '@zgeoff/std';
import type { NixieModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieRuntime } from '../types.ts';
import type { NixieHostDeps } from './build-nixie.ts';
import { readMountedSecret } from './read-mounted-secret.ts';
import { toPinnedImage } from './to-pinned-image.ts';
import type { MountedFiles } from './types.ts';

export interface NixieSandboxImages {
  readonly model: PinnedImage;

  // null when no code image is set, which offers the model no code tools
  readonly code: PinnedImage | null;
}

export interface NixieModelPorts {
  // Opens the one runtime that nixie's sandboxes run on, which holds each image under its name once
  // its host answers. It adds the host's token to the known secrets each time it reads it.
  readonly openRuntime: (
    settings: NixieModelSettings,
    images: NixieSandboxImages,
    mounted: MountedFiles,
  ) => Promise<NixieRuntime>;

  // Reads the bundled program that sends each model request from its sandbox.
  readonly readGuestScript: () => Promise<Uint8Array<ArrayBuffer>>;

  // Where the key and the host's token are read.
  readonly mounted: MountedFiles;
}

// The first model as its settings name it. Each request goes out from a sandbox, and gets the
// provider's key only on its way out of nixie.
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
  const runtime = await ports.openRuntime(settings, images, ports.mounted);

  // A test's clock can jump hours ahead, and a request to the provider still takes real time.
  const sending = createSandboxHarness({
    image: images.model.name,
    guestScript,
    clock: systemClock,
  });

  const key = buildDeploymentKey(settings.keyPath, ports.mounted);

  return {
    model: {
      providers:
        settings.home === null ? [] : [createDeploymentProvider({ ...settings.home, ...key })],
      ...(settings.choice === null
        ? {}
        : { first: { choice: settings.choice, ...(settings.home === null ? key : {}) } }),
      harness: sending.harness,
      sandboxes: { kind: sending.kind, runtime },
    },
    ...(images.code === null ? {} : { code: { runtime, image: images.code.name } }),
  };
}

// The key in the deployment's file, which nixie keeps sealed and takes again when the file changes.
function buildDeploymentKey(keyPath: string | null, mounted: MountedFiles) {
  return keyPath === null
    ? {}
    : {
        readKey: () => readMountedSecret(keyPath, mounted),
        keySetting: 'NIXIE_MODEL_KEY_PATH',
      };
}
