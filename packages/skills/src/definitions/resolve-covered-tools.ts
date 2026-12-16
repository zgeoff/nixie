import type { Skill, SkillsProblem } from '../types.ts';
import { V1_SDK_PREFIX, V1_TOOL_NAMES } from './constants.ts';

export interface ResolvedSkill {
  readonly skill: Skill;
  readonly warnings: readonly SkillsProblem[];
}

// Each covered tool by the name this deployment offers. A v1 name becomes this release's name for
// the same tool. A name that matches no offered tool covers nothing, with a warning that says why.
export function resolveCoveredTools(skill: Skill, tools: readonly string[]): ResolvedSkill {
  const path = `skills/${skill.name}/SKILL.md`;

  const resolved = skill.coveredTools.map((entry) => {
    const renamed = tools.includes(entry) ? entry : findRenamedTool(entry);

    return { entry, renamed };
  });

  const covered = [
    ...new Set(
      resolved.flatMap((item) =>
        item.renamed !== null && tools.includes(item.renamed) ? [item.renamed] : [],
      ),
    ),
  ];

  const warnings = resolved.flatMap((item) => {
    if (item.renamed === null) {
      return [
        {
          path,
          reason: `covered-tools: no tool is named ${item.entry}, so the skill shows before no call of it`,
        },
      ];
    }

    return tools.includes(item.renamed)
      ? []
      : [
          {
            path,
            reason: `covered-tools: ${item.entry} is ${item.renamed} in this release, which this deployment doesn't offer, so the skill shows before no call of it`,
          },
        ];
  });

  return { skill: { ...skill, coveredTools: covered }, warnings };
}

function findRenamedTool(entry: string): string | null {
  const v1Name = entry.startsWith(V1_SDK_PREFIX)
    ? [...V1_TOOL_NAMES.keys()].find((name) => toV1SDKName(name) === entry)
    : entry;

  return V1_TOOL_NAMES.get(v1Name ?? '') ?? null;
}

// v1 gave the model each tool's name with this prefix and every other character than a letter,
// digit, _ or - turned to _.
function toV1SDKName(name: string): string {
  return `${V1_SDK_PREFIX}${name.replaceAll(/[^a-zA-Z0-9_-]/gu, '_')}`;
}
