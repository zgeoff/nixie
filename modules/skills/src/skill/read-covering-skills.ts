import { loadSkillVersions } from '@heynixie/definitions';
import type { CoveringSkill } from '@heynixie/tools/definition';
import type { TaskSkillsQuery } from '../types';
import type { CoveringSkillsContext } from './read-covering-skill-refs';
import { readCoveringSkillRefs } from './read-covering-skill-refs';
import { toSkillBody } from './to-skill-body';

export async function readCoveringSkills(
  context: CoveringSkillsContext,
  query: TaskSkillsQuery,
  tool: string,
  seen: ReadonlySet<string>,
): Promise<readonly CoveringSkill[]> {
  const refs = await readCoveringSkillRefs(context, query, tool, seen);

  if (refs.length === 0) {
    return [];
  }

  const versions = await loadSkillVersions(
    context.log.writer.db,
    refs.map((skill) => skill.skillHash),
  );

  return refs.flatMap((skill) => {
    const version = versions.get(skill.skillHash);

    return version === undefined
      ? []
      : [
          {
            name: skill.name,
            skillHash: skill.skillHash,
            text: toSkillBody(version.files),
            files: [...version.files.keys()].filter((path) => path !== 'SKILL.md').toSorted(),
          },
        ];
  });
}
