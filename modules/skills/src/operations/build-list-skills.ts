import { done } from '@heynixie/kernel';
import { z } from 'zod';
import type { SkillsKit } from '../define-skills-kit.ts';
import { listOutputSchema } from '../schema/constants.ts';
import type { ListedSkill, SkillsParts } from '../types.ts';
import { READ_IMPACT } from './constants.ts';
import { toListedView } from './to-listed-view.ts';

export function buildListSkills(kit: SkillsKit, parts: SkillsParts) {
  return kit.operation({
    description:
      'Returns every skill, retired ones too, each with its version, its files and whether it is on.',
    input: z.strictObject({}),
    output: listOutputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the skills', fields: [] }),
    apply: () => {
      const skills = parts.held.list();

      return done({
        skills: skills.toSorted(compareForPage).map((skill) => toListedView(skills, skill)),
      });
    },
    sources: () => [],
  });
}

// By name, with the assistant's before the one of yours that it stands in front of.
function compareForPage(left: ListedSkill, right: ListedSkill): number {
  if (left.name !== right.name) {
    return left.name < right.name ? -1 : 1;
  }

  return left.layer === 'assistant' ? -1 : 1;
}
