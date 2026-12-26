import type { ReadTx } from '@heynixie/kernel';
import type { SettingsIssue } from '@heynixie/settings';
import type { CopiesKept } from '../copies/types.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type { AddedEntry, Choices, ContextWindows, ModelsDeps, ModelsScope } from '../types.ts';
import { pickChoices } from './pick-choices.ts';

export interface ReadChoices {
  readonly choices: Choices;

  // The models that the user typed in, without one that a newer release now lists.
  readonly added: readonly AddedEntry[];
  readonly contextWindows: ContextWindows;
  readonly keepCopies: CopiesKept;

  // Stored choices that can't be read any more, which count as not chosen.
  readonly issues: readonly SettingsIssue[];
}

export async function readChoices<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
): Promise<ReadChoices> {
  const read = await modelsSettings.read(tx);

  const values = read.values;

  return {
    choices: pickChoices(values, deps.first),
    added: values.added.filter((entry) => !isListed(deps.providers, entry)),
    contextWindows: values.contextWindows,
    keepCopies: values.keepCopies,
    issues: read.issues,
  };
}

function isListed(
  providers: ModelsDeps<unknown>['providers'],
  entry: Pick<AddedEntry, 'provider' | 'id'>,
): boolean {
  const provider = providers.find((candidate) => candidate.id === entry.provider);

  return provider?.models.some((model) => model.id === entry.id) === true;
}
