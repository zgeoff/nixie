import type { PlannedTask } from '../types';
import { pickTaskAccounts } from './pick-task-accounts';
import type { Givable, GivenSettings } from './types';

// The v2 name of each v1 skill that v2 names in another way.
const SKILL_RENAMES: Readonly<Record<string, string>> = { 'devices:widgets': 'screens:widgets' };

// The model, the skills and the accounts of a v1 definition that nixie holds. The rest is left out, since
// tasks.create refuses the whole task for a name it doesn't know.
export function pickGivenSettings(
  task: Pick<PlannedTask, 'model' | 'skills' | 'accountPins'>,
  givable: Givable,
): GivenSettings {
  const hasModel = task.model !== null && givable.models.has(task.model);
  const skills = task.skills.map((name) => ({ name, given: SKILL_RENAMES[name] ?? name }));
  const missing = skills.filter((skill) => !givable.skills.has(skill.given));

  return {
    model: hasModel ? task.model : null,
    skills: skills.filter((skill) => givable.skills.has(skill.given)).map((skill) => skill.given),
    ...pickTaskAccounts(task.accountPins, givable.accountIDs),
    dropped: [
      ...(task.model === null || hasModel
        ? []
        : [
            `the model ${task.model}, so it runs on the usual one until you pick another on its page`,
          ]),
      ...(missing.length === 0
        ? []
        : [
            `the ${missing.length === 1 ? 'skill' : 'skills'} ${missing.map((skill) => skill.name).join(', ')}, which v2 doesn't have`,
          ]),
    ],
  };
}
