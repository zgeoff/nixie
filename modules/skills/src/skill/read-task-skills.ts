import type { SkillVersion } from '@heynixie/definitions';
import { loadSkillVersions } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import type { TaskSkillsQuery } from '../types';
import { collectTaskSkillRefs } from './collect-task-skill-refs';

export async function readTaskSkills(
  log: Log,
  query: TaskSkillsQuery,
): Promise<readonly SkillVersion[]> {
  const refs = collectTaskSkillRefs(query);

  const versions = await loadSkillVersions(
    log.writer.db,
    refs.map((skill) => skill.skillHash),
  );

  return [...versions.values()];
}
