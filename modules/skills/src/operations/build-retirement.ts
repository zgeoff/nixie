import { done, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { SkillsKit } from '../define-skills-kit.ts';
import { retireInputSchema, retireOutputSchema, retireRefusalSchema } from '../schema/constants.ts';
import type { RetireRefusal } from '../schema/constants.ts';
import type { SkillsParts } from '../types.ts';
import { pickRetirementStep } from './pick-retirement-step.ts';
import { readNamed } from './read-named.ts';
import { toChangeImpact } from './to-change-impact.ts';
import { writeSkillRetirement } from './write-skill-retirement.ts';

export interface RetirementWords {
  readonly retired: boolean;
  readonly toolName: string;
  readonly description: string;
}

// Retiring and restoring differ only in which way the skill goes. Each counts as a write too, so a rule
// about writing a skill covers it.
export function buildRetirement(kit: SkillsKit, parts: SkillsParts, words: RetirementWords) {
  const retired = words.retired;

  return kit.operation({
    toolName: words.toolName,
    description: words.description,
    input: retireInputSchema,
    output: retireOutputSchema,
    refusal: retireRefusalSchema,
    effects: [retired ? 'skills.retire' : 'skills.restore', 'skills.write'],
    describeRefusal: describeRetireRefusal,
    check: async (input, tx) => {
      const asker = await parts.readAsker(tx);

      const step = pickRetirementStep(parts.held.listAll(), asker, { name: input.name, retired });

      if (step.kind === 'refused') {
        await readNamed(tx, parts, input.name);
      }

      return step.kind === 'refused' ? refuse(step.refusal) : undefined;
    },
    impact: (input) =>
      toChangeImpact({
        name: input.name,
        named: parts.held.list().filter((skill) => skill.name === input.name),
        undoable: true,
      }),
    describe: (input) => ({
      sentence: `${retired ? 'Retire' : 'Restore'} the skill ${input.name}`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const request = { name: input.name, retired };

      const asker = await parts.readAsker(tx);

      const step = pickRetirementStep(parts.held.listAll(), asker, request);

      if (step.kind === 'refused') {
        await readNamed(tx, parts, input.name);

        return refuse(step.refusal);
      }

      const output = await writeSkillRetirement(tx, parts.versions, step.skill, request);

      return done(output);
    },
    sources: () => [],
  });
}

function describeRetireRefusal(refusal: RetireRefusal): string {
  return match(refusal)
    .with({ kind: 'refused' }, (refused) => refused.reason)
    .with({ kind: 'not-listed' }, () => 'No skill on your list has that name.')
    .exhaustive();
}
