import type { TaskDefinition } from '../task/types';
import type { ParsedSkill } from '../types';
import { buildSHA256 } from '../utils/build-sha256';
import { checkSkillFiles } from './check-skill-files';

interface ModuleSkill {
  readonly module: string;
  readonly name: string;
  readonly text: string;
  readonly isEnabled: boolean;
}

// Set once before the server reads the definitions. Keep disabled names so that turning a
// feature off does not invalidate a manifest or task that still lists one of its skills.
let entries = new Map<string, ParsedSkill | null>();

export const moduleSkills = {
  set: (skills: readonly ModuleSkill[]): void => {
    entries = new Map(
      skills.map((skill) => {
        const name = `${skill.module}:${skill.name}`;

        return [name, skill.isEnabled ? buildSkill(name, skill) : null];
      }),
    );
  },
  names: (): readonly string[] => [...entries.keys()],
  has: (name: string): boolean => entries.has(name),
  isAvailable: (name: string): boolean => !name.includes(':') || Boolean(entries.get(name)),
  select: (
    conversation: readonly string[],
    tasks: readonly TaskDefinition[],
  ): readonly ParsedSkill[] => {
    const listed = tasks.map((task) => task.form['skills']).filter((names) => Array.isArray(names));

    return [...entries.values()].filter(
      (skill): skill is ParsedSkill =>
        skill !== null &&
        (conversation.includes(skill.name) || listed.some((names) => names.includes(skill.name))),
    );
  },
};

function buildSkill(name: string, skill: ModuleSkill): ParsedSkill {
  const parsed = checkSkillFiles(skill.name, [{ path: 'SKILL.md', text: skill.text }]);

  if (!('skillHash' in parsed)) {
    throw new Error(
      `Invalid module skill ${name}: ${parsed.map((problem) => problem.reason).join(', ')}`,
    );
  }

  // A personal copy of the same file has a different name. Its stored version must keep it.
  return { ...parsed, name, skillHash: buildSHA256(`${name}\n${parsed.skillHash}`) };
}
