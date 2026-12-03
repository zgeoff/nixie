import type { SkillRef } from '@heynixie/definitions';
import { readSkillCoveredTools } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import { isToolCovered } from './is-tool-covered';
import type { TaskSkillsQuery } from './load-or-pin-task-skill-refs';
import { loadOrPinTaskSkillRefs } from './load-or-pin-task-skill-refs';

export interface CoveringSkillsContext {
  readonly log: Log;

  // the tools each skill version covers, by skill hash; a hash never changes what it covers, so the
  // map lasts the process
  readonly coveredTools: Map<string, readonly string[]>;
}

// The skills of the run's pin whose covered tools name one of the tools, in name order.
export async function readCoveringSkillRefs(
  context: CoveringSkillsContext,
  query: TaskSkillsQuery,
  tools: readonly string[],
): Promise<readonly SkillRef[]> {
  const pin = await loadOrPinTaskSkillRefs(context.log, query);

  const missing = pin
    .map((skill) => skill.skillHash)
    .filter((skillHash) => !context.coveredTools.has(skillHash));

  if (missing.length > 0) {
    const read = await readSkillCoveredTools(context.log.writer.db, missing);

    for (const [skillHash, covered] of read) {
      context.coveredTools.set(skillHash, covered);
    }
  }

  return pin
    .filter((skill) => {
      const covered = context.coveredTools.get(skill.skillHash) ?? [];

      return tools.some((tool) => isToolCovered(covered, tool));
    })
    .toSorted((first, second) => first.name.localeCompare(second.name, 'en'));
}
