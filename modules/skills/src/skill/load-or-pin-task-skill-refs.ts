import type { DefinitionsInForce, SkillRef } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import { loadSkillPin } from './load-skill-pin';
import { recordSkillPin } from './record-skill-pin';

export interface TaskSkillsQuery {
  readonly thread: string;

  readonly inForce: DefinitionsInForce | null;

  readonly list: readonly string[];

  // Set for a run whose list is its own, such as a job run or a worker run. The result then holds
  // only the pinned skills on the list, so a skill off the list stays out whatever the thread pinned.
  readonly isRestricted?: boolean;
}

// The skill versions the run may read, from the thread's pin, which the first lookup records.
export async function loadOrPinTaskSkillRefs(
  log: Log,
  query: TaskSkillsQuery,
): Promise<readonly SkillRef[]> {
  const recorded = await readOrRecordPin(log, query);

  const listed = new Set(query.list);

  return query.isRestricted === true
    ? recorded.filter((skill) => listed.has(skill.name))
    : recorded;
}

async function readOrRecordPin(log: Log, query: TaskSkillsQuery): Promise<readonly SkillRef[]> {
  const pin = await loadSkillPin(log, query.thread);

  if (pin !== null) {
    return pin;
  }

  if (query.inForce === null) {
    return [];
  }

  return recordSkillPin(log, { thread: query.thread, inForce: query.inForce, list: query.list });
}
