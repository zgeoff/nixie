import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SendRequest } from '@heynixie/model-provider';
import type { SandboxRuntime, ToolTargetResolver } from '@heynixie/sandbox';
import { buildImpPort, startImpRuntime, startImpSandboxes } from '@heynixie/sandbox-imp';
import type { ImpSandboxImage, ImpSandboxes } from '@heynixie/sandbox-imp';
import { systemClock } from '@zgeoff/std';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildHostSandboxes } from './build-host-sandboxes.ts';
import type { NixieModelSettings } from './pick-model-settings.ts';
import type { ModelSandboxFailure } from './start-model-sandboxes.ts';
import { MODEL_GUEST_OWNER } from './start-model-sandboxes.ts';
import { startNixieModel } from './start-nixie-model.ts';
import type { NixieModelRunning } from './start-nixie-model.ts';

// The sandboxes the guests run in, the runtime the model's code runs on, and the guest each guest
// sandbox runs.
export interface ModelHostPorts {
  readonly openSandboxes: (toolTarget: ToolTargetResolver) => Promise<ImpSandboxes>;

  // opened only when a code image is set
  readonly openRuntime: () => Promise<SandboxRuntime>;
  readonly readGuestScript: () => Promise<Uint8Array<ArrayBuffer>>;
}

export interface ModelFromSettingsDeps {
  readonly onFailure: (failure: ModelSandboxFailure) => void;

  // the platform's fetch, which the model's API calls send through
  readonly send: SendRequest;

  // left out, the operator's impd and the guest the release build writes
  readonly ports?: ModelHostPorts;
}

export interface ModelFromSettings extends NixieModelRunning {
  // where the model's code runs; null when no code image is set
  readonly code: NixieCodeRunner | null;

  // Names the installation once its store is held, removes the guest sandboxes its own last run
  // left, and lets the guests start.
  readonly claim: (installationID: string) => Promise<number>;
}

// the names impd holds the pinned images under
const MODEL_IMAGE_NAME = 'nixie-model-guest';
const CODE_IMAGE_NAME = 'nixie-code';

// Starts the production model on a runtime other hosts may share: impd unless the caller passes its
// own ports. No guest sandbox is removed or started until the caller claims the installation whose
// store it holds. With a code image set, it opens the runtime the model's code runs on.
export async function startModelFromSettings(
  settings: NixieModelSettings,
  dataPath: string,
  deps: ModelFromSettingsDeps,
): Promise<ModelFromSettings> {
  const ports = deps.ports ?? buildImpdPorts(settings);
  const socketPath = `${dataPath}.model.sock`;

  const shared = await ports.openSandboxes(() => ({ path: socketPath }));
  const guestScript = await ports.readGuestScript();

  const host = buildHostSandboxes(shared, [MODEL_GUEST_OWNER]);

  await host.sandboxes.addImage({ name: MODEL_IMAGE_NAME, ref: settings.image });

  const code =
    settings.codeImage === null
      ? null
      : await openCodeRunner(ports, host.sandboxes, {
          name: CODE_IMAGE_NAME,
          ref: settings.codeImage,
        });

  const running = await startNixieModel({
    profile: settings.profile,
    contextWindow: settings.contextWindow,
    readSecret: () => readTrimmed(settings.keyPath),
    send: deps.send,
    socketPath,
    sandboxes: host.sandboxes,
    image: MODEL_IMAGE_NAME,
    guestScript,
    clock: systemClock,
    onFailure: deps.onFailure,
  });

  return {
    model: running.model,
    code,
    claim: host.claim,
    stop: async () => {
      host.close();

      await running.stop();
    },
  };
}

// The operator's impd, and the guest the release build writes beside the bundled command.
function buildImpdPorts(settings: NixieModelSettings): ModelHostPorts {
  return {
    openSandboxes: async (toolTarget) => {
      const token = await readTrimmed(settings.impdTokenPath);

      return startImpSandboxes({
        port: buildImpPort({ url: settings.impdURL, token }),
        toolTarget,
      });
    },
    openRuntime: async () => {
      const token = await readTrimmed(settings.impdTokenPath);

      return startImpRuntime({ port: buildImpPort({ url: settings.impdURL, token }), images: [] });
    },
    readGuestScript: async () => {
      const bytes = await Bun.file(join(import.meta.dir, 'model-guest.js')).arrayBuffer();

      return new Uint8Array(bytes);
    },
  };
}

async function readTrimmed(path: string): Promise<string> {
  const text = await readFile(path, 'utf8');

  return text.trim();
}

// The runtime makes a sandbox from an image impd holds by name, and impd may evict an image that no
// imp uses, so it adds the code image now and again before each create.
async function openCodeRunner(
  ports: ModelHostPorts,
  sandboxes: Pick<ImpSandboxes, 'addImage'>,
  image: ImpSandboxImage,
): Promise<NixieCodeRunner> {
  await sandboxes.addImage(image);

  const runtime = await ports.openRuntime();

  return {
    image: image.name,
    runtime: {
      ...runtime,
      create: async (id, spec, answer) => {
        await sandboxes.addImage(image);

        return runtime.create(id, spec, answer);
      },
    },
  };
}
