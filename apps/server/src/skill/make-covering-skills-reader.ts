import type { DefinitionsInForce } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import { readCoveringSkillRefs, readCoveringSkills } from '@heynixie/skills';
import type { CoveringSkill, ToolRun } from '@heynixie/tools/definition';
import { readRunSkillList } from './read-run-skill-list';

export interface CoveringSkillsReader {
  // the skills a call of the tool shows the run, as skill.read would return them
  readonly readCoveringSkills: (run: ToolRun, tool: string) => Promise<readonly CoveringSkill[]>;

  // the names of the run's skills that cover one of the tools
  readonly readCoveringSkillNames: (
    run: ToolRun,
    tools: readonly string[],
  ) => Promise<readonly string[]>;
}

export interface CoveringSkillsInputs {
  readonly log: Log;
  readonly readInForce: () => DefinitionsInForce | null;
}

// The skills come from the run's pin, kept to the run's own list when it has one, as skill.read
// reads them. What each version covers stays in memory, because a version never changes.
export function makeCoveringSkillsReader(inputs: CoveringSkillsInputs): CoveringSkillsReader {
  const context = { log: inputs.log, coveredTools: new Map<string, readonly string[]>() };

  const readQuery = (run: ToolRun) => {
    const inForce = inputs.readInForce();

    return {
      thread: run.thread,
      inForce,
      list: readRunSkillList(run, inForce),
      isRestricted: run.skills !== undefined,
    };
  };

  return {
    readCoveringSkills: (run, tool) => readCoveringSkills(context, readQuery(run), tool),
    readCoveringSkillNames: async (run, tools) => {
      const refs = await readCoveringSkillRefs(context, readQuery(run), tools);

      return refs.map((skill) => skill.name);
    },
  };
}
