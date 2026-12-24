import type { ReadTx } from '@heynixie/kernel';
import type { SettingsIssue } from '@heynixie/settings';
import { modelsSettings } from '../settings/models-settings.ts';
import type { Choices, ModelsDeps, ModelsScope } from '../types.ts';
import { pickChoices } from './pick-choices.ts';

export interface ReadChoices {
  readonly choices: Choices;

  // Stored choices that can't be read any more, which count as not chosen.
  readonly issues: readonly SettingsIssue[];
}

export async function readChoices<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
): Promise<ReadChoices> {
  const read = await modelsSettings.read(tx);

  return { choices: pickChoices(read.values, deps.first), issues: read.issues };
}
