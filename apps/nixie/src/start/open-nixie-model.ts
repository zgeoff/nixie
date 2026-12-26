import { createDeploymentProvider, createSandboxHarness } from '@heynixie/model-provider';
import { createPageReader } from '@heynixie/page-reader';
import type { PinnedImage } from '@heynixie/sandbox-imp';
import { createScriptProcess } from '@heynixie/script-process';
import { systemClock } from '@zgeoff/std';
import type { NixieModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieRuntime } from '../types.ts';
import { readMountedSecret } from './read-mounted-secret.ts';
import { toPinnedImage } from './to-pinned-image.ts';
import type { MountedFiles, NixieHostDeps } from './types.ts';

export interface NixieSandboxImages {
  readonly model: PinnedImage;

  // null when no code image is set, which offers the model no code tools
  readonly code: PinnedImage | null;

  // null when no computer image is set, which gives nixie no computer
  readonly computer: PinnedImage | null;

  // null when no image is set that draws previews
  readonly render: PinnedImage | null;
}

// The programs that nixie runs in sandboxes: one sends each request to the model, one replays the
// scripts that the model writes, and one reads the text of a web page.
export type GuestProgram = 'model-guest' | 'script-guest' | 'page-guest';

export interface NixieModelPorts {
  // Opens the one runtime that nixie's sandboxes run on, which holds each image under its name once
  // its host answers. It adds the host's token to the known secrets each time it reads it.
  readonly openRuntime: (
    settings: NixieModelSettings,
    images: NixieSandboxImages,
    mounted: MountedFiles,
  ) => Promise<NixieRuntime>;

  // Reads a bundled program.
  readonly readGuestScript: (program: GuestProgram) => Promise<Uint8Array<ArrayBuffer>>;

  // Where the key and the host's token are read.
  readonly mounted: MountedFiles;
}

// The first model as its settings name it. Each request goes out from a sandbox, and gets the
// provider's key only on its way out of nixie.
export async function openNixieModel(
  settings: NixieModelSettings,
  ports: NixieModelPorts,
): Promise<Pick<NixieHostDeps, 'model' | 'code' | 'computer' | 'render' | 'scripts' | 'pages'>> {
  const images: NixieSandboxImages = {
    model: toPinnedImage('nixie-model-guest', settings.image),
    code: settings.codeImage === null ? null : toPinnedImage('nixie-code', settings.codeImage),
    computer:
      settings.computerImage === null
        ? null
        : toPinnedImage('nixie-computer', settings.computerImage),
    render:
      settings.renderImage === null ? null : toPinnedImage('nixie-render', settings.renderImage),
  };

  // read first, so a build without one fails before nixie reaches the sandbox runtime
  const guestScript = await ports.readGuestScript('model-guest');
  const scriptProgram = await ports.readGuestScript('script-guest');
  const pageProgram = await ports.readGuestScript('page-guest');
  const runtime = await ports.openRuntime(settings, images, ports.mounted);

  // A test's clock can jump hours ahead, and a request to the provider still takes real time.
  const sending = createSandboxHarness({
    image: images.model.name,
    guestScript,
    clock: systemClock,
  });

  const key = buildDeploymentKey(settings.keyPath, 'NIXIE_MODEL_KEY_PATH', ports.mounted);

  return {
    model: {
      providers: [
        ...settings.homeModels.map((listed) => {
          const { keyPath, ...home } = listed;

          return createDeploymentProvider({
            ...home,
            ...buildDeploymentKey(keyPath, 'NIXIE_HOME_MODELS', ports.mounted),
          });
        }),
        ...(settings.home === null ? [] : [createDeploymentProvider({ ...settings.home, ...key })]),
      ],
      ...(settings.choice === null
        ? {}
        : { first: { choice: settings.choice, ...(settings.home === null ? key : {}) } }),
      harness: sending.harness,
      sandboxes: { kind: sending.kind, runtime },
    },
    scripts: {
      runtime,

      // the image needs only Bun, which the model's has
      process: createScriptProcess({
        image: images.model.name,
        guestScript: scriptProgram,
        clock: systemClock,
      }),
    },
    pages: {
      runtime,
      reader: createPageReader({ image: images.model.name, guestScript: pageProgram }),
    },
    ...(images.code === null ? {} : { code: { runtime, image: images.code.name } }),
    ...(images.computer === null ? {} : { computer: { runtime, image: images.computer.name } }),
    ...(images.render === null ? {} : { render: { runtime, image: images.render.name } }),
  };
}

// The key in the deployment's file, which nixie keeps sealed and takes again when the file changes.
function buildDeploymentKey(keyPath: string | null, keySetting: string, mounted: MountedFiles) {
  return keyPath === null
    ? {}
    : {
        readKey: () => readMountedSecret(keyPath, mounted),
        keySetting,
      };
}
