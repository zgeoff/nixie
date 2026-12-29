import { done } from '@heynixie/kernel';
import { z } from 'zod';
import type { SkillsKit } from '../define-skills-kit.ts';
import { listOutputSchema } from '../schema/constants.ts';
import type { SkillsParts } from '../types.ts';
import { READ_IMPACT } from './constants.ts';
import { toListedView } from './to-listed-view.ts';

const inputSchema = z.strictObject({});

export function buildListSkills(kit: SkillsKit, parts: SkillsParts) {
  return kit.operation({
    description:
      'Returns every skill, retired ones too, each with its version, its files and whether it is on.',
    input: inputSchema,
    output: listOutputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the skills', fields: [] }),
    apply: () => {
      const skills = parts.held.listAll();

      return done({
        skills: skills
          .toSorted((left, right) => (left.name < right.name ? -1 : 1))
          .map((skill) => toListedView(skill)),
      });
    },
    sources: () => [],
  });
}
