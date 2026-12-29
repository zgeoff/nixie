import type { ReadTx } from '@heynixie/kernel';
import type { ModelAgentTarget, ModelsDeps, ModelsScope, ReadAgentModelAccess } from '../types.ts';
import { listOffered } from './list-offered.ts';
import { readChoices } from './read-choices.ts';

export async function readAgentModelOptions<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  target: ModelAgentTarget,
  readAccess: ReadAgentModelAccess | undefined,
): Promise<{ name: string; about: string }[] | null> {
  if (readAccess === undefined) {
    return null;
  }

  const read = await readChoices(tx, deps);

  const choices = Object.entries(read.choices.agentModels).filter(([, model]) => {
    const provider = deps.providers.find((candidate) => candidate.id === model.choice.provider);

    return (
      provider !== undefined &&
      listOffered(provider, read.added).some((offered) => offered.id === model.choice.model)
    );
  });

  const allowed = await readAccess(tx.wired, target, Object.fromEntries(choices));

  return allowed === null
    ? null
    : choices.flatMap(([name, model]) => (allowed.has(name) ? [{ name, about: model.about }] : []));
}
