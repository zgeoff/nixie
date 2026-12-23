import { createDeploymentProvider, createSandboxHarness } from '@heynixie/model-provider';
import type { PinnedImage } from '@heynixie/sandbox-imp';
import { systemClock } from '@zgeoff/std';
import type { NixieModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieRuntime } from '../types.ts';
import type { NixieHostDeps } from './build-nixie.ts';
import { readMountedSecret } from './read-mounted-secret.ts';
import { toPinnedImage } from './to-pinned-image.ts';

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
    mountedSecrets: Set<string>,
  ) => Promise<NixieRuntime>;

  // Reads the bundled program that sends each model request from its sandbox.
  readonly readGuestScript: () => Promise<Uint8Array<ArrayBuffer>>;

  // Gets each secret that is read from a mounted file, for the vault to scrub.
  readonly mountedSecrets: Set<string>;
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
  const runtime = await ports.openRuntime(settings, images, ports.mountedSecrets);

  // A test's clock can jump hours ahead, and a request to the provider still takes real time.
  const sending = createSandboxHarness({
    image: images.model.name,
    guestScript,
    clock: systemClock,
  });

  const key = buildDeploymentKey(settings.keyPath, ports.mountedSecrets);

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
function buildDeploymentKey(keyPath: string | null, mountedSecrets: Set<string>) {
  return keyPath === null
    ? {}
    : {
        readKey: () => readMountedSecret(keyPath, mountedSecrets),
        keySetting: 'NIXIE_MODEL_KEY_PATH',
      };
}
