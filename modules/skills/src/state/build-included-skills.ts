import invariant from 'tiny-invariant';
import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import type { IncludedSkill, SkillToInclude } from '../types.ts';

// The skills that features bring, by name. Each passes the checks of a written skill, under the part of
// its name behind the colon. Nobody can write under such a name, because those checks refuse a colon.
export function buildIncludedSkills(
  brought: readonly SkillToInclude[],
): ReadonlyMap<string, Omit<IncludedSkill, 'isOn'>> {
  return new Map(
    brought.map((one) => {
      const [feature, folder, ...rest] = one.name.split(':');

      invariant(
        feature !== undefined && feature !== '' && folder !== undefined && rest.length === 0,
        `the skill ${one.name} has the name of its feature in front`,
      );

      const files = Object.entries(one.files).map(([path, text]) => ({ path, text }));
      const checked = checkWrittenSkill(folder, files);

      invariant(
        checked.kind === 'checked',
        `the skill ${one.name} checks: ${checked.kind === 'refused' ? checked.problems.join('; ') : ''}`,
      );

      const skill = checked.skill;

      return [
        one.name,
        {
          item: null,
          layer: 'included',
          state: 'active',
          name: one.name,
          description: skill.description,
          version: skill.version,
          coveredTools: skill.coveredTools,
          body: skill.body,
          files: [...skill.files.keys()].filter((path) => path !== 'SKILL.md').toSorted(),
          texts: skill.files,
        },
      ];
    }),
  );
}
