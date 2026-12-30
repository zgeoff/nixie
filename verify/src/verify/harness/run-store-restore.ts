import { toSettledResult } from '@zgeoff/std';
import type { NixieRunner } from './create-nixie-runner.ts';
import type { ModelAPI } from './start-model-api.ts';

export async function runStoreRestore(
  nixie: NixieRunner,
  model: ModelAPI,
  folder: string,
  setsStoreAside: boolean,
): Promise<void> {
  const restored = await toSettledResult(nixie.restore(folder, { setsStoreAside }));

  // A failed restore leaves the store as it was, unless the store went first.
  if (restored.status === 'fulfilled' || setsStoreAside) {
    model.reset(nixie.readModel());
  }

  if (restored.status === 'rejected') {
    throw restored.reason;
  }
}
