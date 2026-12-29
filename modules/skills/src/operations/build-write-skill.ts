import { done } from '@heynixie/kernel';
import type { SkillsKit } from '../define-skills-kit.ts';
import { writeInputSchema, writeOutputSchema, writeRefusalSchema } from '../schema/constants.ts';
import type { WriteInput } from '../schema/constants.ts';
import { isSkillChangeCurrent } from '../state/is-skill-change-current.ts';
import type { SkillAsker, SkillsParts } from '../types.ts';
import { SKILL_CHANGED } from './constants.ts';
import { describeSkillRefusal } from './describe-skill-refusal.ts';
import { pickSkillWrite } from './pick-skill-write.ts';
import type { SkillWriteStep } from './pick-skill-write.ts';
import { toChangeImpact } from './to-change-impact.ts';
import { writeSkill } from './write-skill.ts';

export function buildWriteSkill(kit: SkillsKit, parts: SkillsParts) {
  const listNamed = (name: string) => parts.held.list().filter((skill) => skill.name === name);

  const pickStep = (input: WriteInput, asker: SkillAsker): SkillWriteStep => {
    const step = pickSkillWrite(parts.held.list(), asker, {
      name: input.name,
      base: input.version ?? null,
      files: input.files,
    });

    if (step.kind === 'refused' && step.refusal.kind === 'not-listed') {
      return step;
    }

    return isSkillChangeCurrent(parts.held, input.name, input.changeID)
      ? step
      : { kind: 'refused', refusal: { kind: 'refused', problems: [SKILL_CHANGED] } };
  };

  return kit.operation({
    toolName: 'skills_write',
    description:
      'Creates a skill, or replaces one with all its files, and returns its version. Use it to save steps that work for a recurring job. To change one file, use skills_edit. Each file can hold up to 1 MiB and the whole skill up to 10 MiB.',
    input: writeInputSchema,
    output: writeOutputSchema,
    refusal: writeRefusalSchema,
    describeRefusal: describeSkillRefusal,
    check: async (input, tx) => {
      const asker = await parts.readAsker(tx);

      const step = pickStep(input, asker);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: (input, tx) =>
      toChangeImpact(tx, { name: input.name, named: listNamed(input.name), undoable: false }),
    describe: (input) => ({
      sentence: `Write the skill ${input.name}`,
      fields: input.files.map((file) => ({ label: file.path, value: file.text })),
    }),
    apply: async (tx, input) => {
      const asker = await parts.readAsker(tx);

      const step = pickStep(input, asker);

      if (step.kind === 'refused') {
        return step;
      }

      const output = await writeSkill(tx, parts.versions, step);

      return done(output);
    },
  });
}
