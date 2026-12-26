import type { ConversionSession } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { PlannedTask } from '../types';
import type { Givable } from './pick-given-settings';

// The task models, the skills and the accounts that nixie holds as the conversion goes on, as whoever
// defined the task sees them. It reads only what the task names, and an area that can't answer holds
// nothing.
export async function readGivable(
  session: ConversionSession,
  task: Pick<PlannedTask, 'model' | 'skills' | 'accountPins' | 'definedBy'>,
): Promise<Givable> {
  const models = task.model === null ? [] : await readModelNames(session);
  const skills = task.skills.length === 0 ? [] : await readSkillNames(session, task.definedBy);
  const accountIDs = task.accountPins.length === 0 ? [] : await readAccountIDs(session);

  return { models: new Set(models), skills: new Set(skills), accountIDs: new Set(accountIDs) };
}

async function readModelNames(session: ConversionSession): Promise<readonly string[]> {
  const read = await session.act('owner', 'models.read', {});

  const value = read.kind === 'done' && isRecord(read.value) ? read.value : {};

  return isRecord(value['taskModels']) ? Object.keys(value['taskModels']) : [];
}

async function readSkillNames(
  session: ConversionSession,
  definedBy: PlannedTask['definedBy'],
): Promise<readonly string[]> {
  const read = await session.act(definedBy ?? 'owner', 'skills.list', {});

  const value = read.kind === 'done' && isRecord(read.value) ? read.value : {};
  const listed: readonly unknown[] = Array.isArray(value['skills']) ? value['skills'] : [];

  return listed.flatMap((skill) =>
    isRecord(skill) && typeof skill['name'] === 'string' ? [skill['name']] : [],
  );
}

// Those that are on, since a task can be given no other.
async function readAccountIDs(session: ConversionSession): Promise<readonly string[]> {
  const read = await session.act('owner', 'google.list-accounts', {});

  const value = read.kind === 'done' && isRecord(read.value) ? read.value : {};
  const listed: readonly unknown[] = Array.isArray(value['accounts']) ? value['accounts'] : [];

  return listed.flatMap((account) =>
    isRecord(account) && account['isOn'] === true && typeof account['accountID'] === 'string'
      ? [account['accountID']]
      : [],
  );
}
