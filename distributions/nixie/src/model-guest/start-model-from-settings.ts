import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { buildImpPort, startImpSandboxes } from '@heynixie/sandbox-imp';
import { systemClock } from '@zgeoff/std';
import type { NixieModelSettings } from './pick-model-settings.ts';
import type { ModelSandboxFailure } from './start-model-sandboxes.ts';
import { startNixieModel } from './start-nixie-model.ts';
import type { NixieModelRunning } from './start-nixie-model.ts';

// the name impd holds the guests' pinned image under
const MODEL_IMAGE_NAME = 'nixie-model-guest';

// Starts the production model: the guests run in imps of the operator's impd, from the guest the
// release build writes beside the bundled command, and the broker listens beside the store.
export async function startModelFromSettings(
  settings: NixieModelSettings,
  dataPath: string,
  onFailure: (failure: ModelSandboxFailure) => void,
): Promise<NixieModelRunning> {
  const socketPath = join(dirname(dataPath), 'model-broker.sock');

  const token = await readTrimmed(settings.impdTokenPath);

  const sandboxes = startImpSandboxes({
    port: buildImpPort({ url: settings.impdURL, token }),
    toolTarget: () => ({ path: socketPath }),
  });

  await sandboxes.addImage({ name: MODEL_IMAGE_NAME, ref: settings.image });

  const guestScript = await Bun.file(join(import.meta.dir, 'model-guest.js')).arrayBuffer();

  return startNixieModel({
    profile: settings.profile,
    readSecret: () => readTrimmed(settings.keyPath),
    send: fetch,
    socketPath,
    sandboxes,
    image: MODEL_IMAGE_NAME,
    guestScript: new Uint8Array(guestScript),
    clock: systemClock,
    contextWindow: settings.contextWindow,
    onFailure,
  });
}

async function readTrimmed(path: string): Promise<string> {
  const text = await readFile(path, 'utf8');

  return text.trim();
}
