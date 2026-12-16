import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { CODE_RUN_OWNER } from '@heynixie/code';
import type { ToolTargetResolver } from '@heynixie/sandbox';
import { buildImpPort, startImpSandboxes } from '@heynixie/sandbox-imp';
import type { ImpSandboxes } from '@heynixie/sandbox-imp';
import { systemClock } from '@zgeoff/std';
import type { NixieCodeRunner } from '../build-nixie-features.ts';
import type { NixieModelSettings } from './pick-model-settings.ts';
import type { ModelSandboxFailure } from './start-model-sandboxes.ts';
import { startNixieModel } from './start-nixie-model.ts';
import type { NixieModelRunning } from './start-nixie-model.ts';

// The sandboxes the guests and the model's code run in, and the guest each guest sandbox runs.
export interface ModelHostPorts {
  readonly openSandboxes: (toolTarget: ToolTargetResolver) => Promise<ImpSandboxes>;
  readonly readGuestScript: () => Promise<Uint8Array<ArrayBuffer>>;
}

export interface ModelFromSettings extends NixieModelRunning {
  // where the model's code runs; null when no code image is set
  readonly code: Omit<NixieCodeRunner, 'clock'> | null;
}

// the names impd holds the pinned images under
const MODEL_IMAGE_NAME = 'nixie-model-guest';
const CODE_IMAGE_NAME = 'nixie-code';

// Starts the production model, and the sandboxes for its code when a code image is set. Guests and
// code runs share one sandbox runtime, the operator's impd unless the caller passes its own ports.
// The broker listens beside the store. Code sandboxes a stopped host left are removed first.
export async function startModelFromSettings(
  settings: NixieModelSettings,
  dataPath: string,
  onFailure: (failure: ModelSandboxFailure) => void,
  ports: ModelHostPorts = buildImpdPorts(settings),
): Promise<ModelFromSettings> {
  const socketPath = join(dirname(dataPath), 'model-broker.sock');

  const sandboxes = await ports.openSandboxes(() => ({ path: socketPath }));

  await sandboxes.addImage({ name: MODEL_IMAGE_NAME, ref: settings.image });

  if (settings.codeImage !== null) {
    await sandboxes.addImage({ name: CODE_IMAGE_NAME, ref: settings.codeImage });
  }

  await sandboxes.removeOwned(CODE_RUN_OWNER);

  const guestScript = await ports.readGuestScript();

  const running = await startNixieModel({
    profile: settings.profile,
    readSecret: () => readTrimmed(settings.keyPath),
    send: fetch,
    socketPath,
    sandboxes,
    image: MODEL_IMAGE_NAME,
    guestScript,
    clock: systemClock,
    contextWindow: settings.contextWindow,
    onFailure,
  });

  return {
    ...running,
    code: settings.codeImage === null ? null : { sandboxes, image: CODE_IMAGE_NAME },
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
