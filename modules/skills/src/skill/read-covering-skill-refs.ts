import type { SkillRef } from '@heynixie/definitions';
import { readSkillCoveredTools } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import type { TaskSkillsQuery } from '../types';
import { collectTaskSkillRefs } from './collect-task-skill-refs';
import { isToolCovered } from './is-tool-covered';

export interface CoveringSkillsContext {
  readonly log: Log;

  // the tools each skill version covers, by skill hash; a hash never changes what it covers, so the
  // map lasts the process
  readonly coveredTools: Map<string, readonly string[]>;
}

export async function readCoveringSkillRefs(
  context: CoveringSkillsContext,
  query: TaskSkillsQuery,
  tool: string,
  seen: ReadonlySet<string>,
): Promise<readonly SkillRef[]> {
  const unseen = collectTaskSkillRefs(query).filter((skill) => !seen.has(skill.name));

  const missing = unseen
    .map((skill) => skill.skillHash)
    .filter((skillHash) => !context.coveredTools.has(skillHash));

  if (missing.length > 0) {
    const read = await readSkillCoveredTools(context.log.writer.db, missing);

    for (const [skillHash, covered] of read) {
      context.coveredTools.set(skillHash, covered);
    }
  }

  return unseen
    .filter((skill) => {
      const covered = context.coveredTools.get(skill.skillHash) ?? [];

      return isToolCovered(covered, tool);
    })
    .toSorted((first, second) => first.name.localeCompare(second.name, 'en'));
}
