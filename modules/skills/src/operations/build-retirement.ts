import { done, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import type { SkillsKit } from '../define-skills-kit.ts';
import { retireOutputSchema, retireRefusalSchema } from '../schema/constants.ts';
import type { RetireOutput, RetireRefusal } from '../schema/constants.ts';
import { isSkillChangeCurrent } from '../state/is-skill-change-current.ts';
import type { SkillAsker, SkillsParts } from '../types.ts';
import { SKILL_CHANGED } from './constants.ts';
import { pickRetirementStep } from './pick-retirement-step.ts';
import type { RetirementStep } from './pick-retirement-step.ts';
import { toChangeImpact } from './to-change-impact.ts';
import { writeSkillRetirement } from './write-skill-retirement.ts';

export interface RetirementWords {
  readonly retired: boolean;
  readonly toolName: string;
  readonly description: string;
}

// Retiring and restoring differ only in which way the skill goes. Each counts as a write too, so a rule
// about writing a skill covers it.
export function buildRetirement<
  Input extends { readonly name: string; readonly changeID?: string | undefined },
>(kit: SkillsKit, parts: SkillsParts, words: RetirementWords, inputSchema: z.ZodType<Input>) {
  const retired = words.retired;

  const pickStep = (input: Input, asker: SkillAsker): RetirementStep => {
    const step = pickRetirementStep(parts.held.listAll(), asker, { name: input.name, retired });

    if (!asker.isYou && step.kind === 'refused' && step.refusal.kind === 'not-listed') {
      return step;
    }

    return isSkillChangeCurrent(parts.held, input.name, input.changeID)
      ? step
      : { kind: 'refused', refusal: { kind: 'refused', reason: SKILL_CHANGED } };
  };

  return kit.operation<Input, RetireOutput, RetireRefusal>({
    toolName: words.toolName,
    description: words.description,
    input: inputSchema,
    output: retireOutputSchema,
    refusal: retireRefusalSchema,
    effects: [retired ? 'skills.retire' : 'skills.restore', 'skills.write'],
    describeRefusal: describeRetireRefusal,
    check: async (input, tx) => {
      const asker = await parts.readAsker(tx);

      const step = pickStep(input, asker);

      return step.kind === 'refused' ? refuse(step.refusal) : undefined;
    },
    impact: (input, tx) =>
      toChangeImpact(tx, {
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

      const step = pickStep(input, asker);

      if (step.kind === 'refused') {
        return refuse(step.refusal);
      }

      const output = await writeSkillRetirement(tx, parts.versions, step.skill, request);

      return done(output);
    },
  });
}

function describeRetireRefusal(refusal: RetireRefusal): string {
  return match(refusal)
    .with({ kind: 'refused' }, (refused) => refused.reason)
    .with({ kind: 'not-listed' }, () => 'No skill on your list has that name.')
    .exhaustive();
}
