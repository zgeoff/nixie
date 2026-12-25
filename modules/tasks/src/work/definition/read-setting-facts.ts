import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { readLimitSettings } from '../../settings/read-limit-settings.ts';
import type { TasksScope } from '../../types.ts';
import { readAccounts } from '../choice/read-accounts.ts';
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

  const picked =
    action === null || asked.skills === undefined || asked.skills === null
      ? FOUND
      : await options.pickSkills?.(tx.wired, action, asked.skills);

  return {
    tools: readTaskTools(parts),
    triggers: options.listTriggers(),
    models: await options.listModels(tx.wired),
    accounts: await readAccounts(tx, parts),

    // Without a feature that has skills, a list of them would hold a task to nothing.
    skills: picked ?? { kind: 'unknown', unknown: asked.skills ?? [], skills: [] },
    limits: await readLimitSettings(tx),
    onlyUses: action?.onlyUses ?? [],
  };
}
