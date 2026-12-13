import type { SkillOrigin, SkillVersion } from '@heynixie/definitions';
import { loadSkillVersions } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import type { TaskSkillsQuery } from './load-or-pin-task-skill-refs';
import { loadOrPinTaskSkillRefs } from './load-or-pin-task-skill-refs';

export type { TaskSkillsQuery } from './load-or-pin-task-skill-refs';

export interface TaskSkill extends SkillVersion {
  readonly origin: SkillOrigin;
}

export async function loadOrPinTaskSkills(
  log: Log,
  query: TaskSkillsQuery,
): Promise<readonly TaskSkill[]> {
  const pin = await loadOrPinTaskSkillRefs(log, query);

  const versions = await loadSkillVersions(
    log.writer.db,
    pin.map((skill) => skill.skillHash),
  );

  return pin.flatMap((skill) => {
    const version = versions.get(skill.skillHash);

    return version === undefined ? [] : [{ ...version, origin: skill.origin }];
  });
}
