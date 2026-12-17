import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CODE_RUN_OWNER } from '@heynixie/code';
import type { SendRequest } from '@heynixie/model-provider';
import type { ToolTargetResolver } from '@heynixie/sandbox';
import { buildImpPort, startImpSandboxes } from '@heynixie/sandbox-imp';
import type { ImpSandboxes } from '@heynixie/sandbox-imp';
import { systemClock } from '@zgeoff/std';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildHostSandboxes } from './build-host-sandboxes.ts';
import type { NixieModelSettings } from './pick-model-settings.ts';
import type { ModelSandboxFailure } from './start-model-sandboxes.ts';
import { MODEL_GUEST_OWNER } from './start-model-sandboxes.ts';
import { startNixieModel } from './start-nixie-model.ts';
import type { NixieModelRunning } from './start-nixie-model.ts';

// The sandboxes the guests and the model's code run in, and the guest each guest sandbox runs.
export interface ModelHostPorts {
  readonly openSandboxes: (toolTarget: ToolTargetResolver) => Promise<ImpSandboxes>;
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

  // Names the installation once its store is held, removes the guest and code sandboxes its own
  // last run left, and lets the guests and code runs start.
  readonly claim: (installationID: string) => Promise<number>;
}

// the names impd holds the pinned images under
const MODEL_IMAGE_NAME = 'nixie-model-guest';
const CODE_IMAGE_NAME = 'nixie-code';

// Starts the production model, with the code sandboxes when a code image is set, on a runtime
// other hosts may share: impd unless the caller passes its own ports. No sandbox is removed or
// started until the caller claims the installation whose store it holds.
export async function startModelFromSettings(
  settings: NixieModelSettings,
  dataPath: string,
  deps: ModelFromSettingsDeps,
): Promise<ModelFromSettings> {
  const ports = deps.ports ?? buildImpdPorts(settings);
  const socketPath = `${dataPath}.model.sock`;

  const shared = await ports.openSandboxes(() => ({ path: socketPath }));
  const guestScript = await ports.readGuestScript();

  const host = buildHostSandboxes(shared, [MODEL_GUEST_OWNER, CODE_RUN_OWNER]);

  await host.sandboxes.addImage({ name: MODEL_IMAGE_NAME, ref: settings.image });

  if (settings.codeImage !== null) {
    await host.sandboxes.addImage({ name: CODE_IMAGE_NAME, ref: settings.codeImage });
  }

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
    code:
      settings.codeImage === null ? null : { sandboxes: host.sandboxes, image: CODE_IMAGE_NAME },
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
