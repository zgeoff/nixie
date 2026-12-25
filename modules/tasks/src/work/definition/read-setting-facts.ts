import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { readLimitSettings } from '../../settings/read-limit-settings.ts';
import type { TasksScope } from '../../types.ts';
import { readAccounts } from '../choice/read-accounts.ts';
import { readTriggerNames } from '../choice/read-trigger-names.ts';
import { readTaskTools } from '../read-task-tools.ts';
import type { PickedSkills, TaskParts } from '../types.ts';
import type { AskedSettings, SettingFacts } from './types.ts';

type Asker = Pick<ActionOrigin, 'actor' | 'cause' | 'onlyUses'>;

const FOUND: PickedSkills = { kind: 'found' };

// What nixie has now that a call can give a task, as whoever asks may use it. A card is drawn for nobody
// in particular, once the call was checked, and passes null.
export async function readSettingFacts(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  action: Asker | null,
  asked: Pick<AskedSettings, 'skills'>,
): Promise<SettingFacts> {
  const options = parts.options;
  const names = asked.skills ?? [];

  const picked =
    action === null || names.length === 0
      ? FOUND
      : await options.pickSkills?.(tx.wired, action, names);

  return {
    tools: readTaskTools(parts),
    triggers: readTriggerNames(parts),
    settingTools: options.settingTools,
    models: await options.listModels(tx.wired),
    accounts: await readAccounts(tx, parts),

    // Without a feature that has skills, there are none to give.
    skills: picked ?? { kind: 'unknown', unknown: names, skills: [] },
    limits: await readLimitSettings(tx),
    onlyUses: action?.onlyUses ?? [],
  };
}
