import { done } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { SkillsKit } from '../define-skills-kit.ts';
import { writeInputSchema, writeOutputSchema, writeRefusalSchema } from '../schema/constants.ts';
import type { WriteInput } from '../schema/constants.ts';
import type { SkillsScope } from '../state/create-skill-versions.ts';
import type { SkillAsker, SkillsParts } from '../types.ts';
import { describeSkillRefusal } from './describe-skill-refusal.ts';
import { pickSkillWrite } from './pick-skill-write.ts';
import type { SkillWriteStep } from './pick-skill-write.ts';
import { readNamed } from './read-named.ts';
import { toChangeImpact } from './to-change-impact.ts';
import { writeSkill } from './write-skill.ts';

export function buildWriteSkill(kit: SkillsKit, parts: SkillsParts) {
  const listNamed = (name: string) => parts.held.list().filter((skill) => skill.name === name);

  const readStep = async (
    tx: ReadTx<SkillsScope>,
    input: WriteInput,
    asker: SkillAsker,
  ): Promise<SkillWriteStep> => {
    const step = pickSkillWrite(parts.held.list(), asker, {
      name: input.name,
      base: input.version ?? null,
      files: input.files,
    });

    if (step.kind === 'refused') {
      await readNamed(tx, parts, input.name);
    }

    return step;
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
      const step = await readStep(tx, input, asker);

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
      const step = await readStep(tx, input, asker);

      if (step.kind === 'refused') {
        return step;
      }

      const output = await writeSkill(tx, parts.versions, step);

      return done(output);
    },
  });
}
