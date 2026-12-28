import type { NixieRunner } from './create-nixie-runner.ts';
import type { ModelAPI } from './start-model-api.ts';

export async function runStoreRestore(
  nixie: NixieRunner,
  model: ModelAPI,
  folder: string,
  setsStoreAside: boolean,
): Promise<void> {
  await nixie.restore(folder, { setsStoreAside });

  model.reset(nixie.readModel());
}
