import { checkSkillFiles, moduleSkills } from '@heynixie/definitions';
import type { DefinitionsInForce, ParseProblem, ParsedSkill } from '@heynixie/definitions';
import type { SkillFile } from '../types';
import type { SkillWritePlan } from './types';

export function buildSkillWrite(
  inForce: DefinitionsInForce | null,
  name: string,
  files: readonly SkillFile[],
): SkillWritePlan {
  if (inForce === null) {
    return { status: 'error', message: 'no definitions are in force yet' };
  }

  if (moduleSkills.has(name)) {
    return { status: 'error', message: `${name} is a read-only module skill.` };
  }

  const checked = checkSkillFiles(name, files);

  if (isProblemList(checked)) {
    const problems = checked.map((problem) => `${problem.path}: ${problem.reason}`);

    return { status: 'error', message: `the skill fails the seed checks: ${problems.join('; ')}` };
  }

  const base = inForce.skills.find((candidate) => candidate.name === name);

  if (base?.skillHash === checked.skillHash) {
    return { status: 'error', message: `the files match the version of ${name} in force` };
  }

  return {
    status: 'ready',
    skill: checked,
    baseHash: base?.skillHash ?? null,
    definitions: { snapshotHash: inForce.snapshotHash, personaVersion: inForce.personaVersion },
  };
}

function isProblemList(
  checked: ParsedSkill | readonly ParseProblem[],
): checked is readonly ParseProblem[] {
  return Array.isArray(checked);
}
