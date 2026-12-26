import { normalize } from 'node:path/posix';
import { done, invalid, refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { SkillsKit } from '../define-skills-kit.ts';
import { pickAskedSkills } from '../lists/pick-asked-skills.ts';
import { pickInForce } from '../lists/pick-in-force.ts';
import { editInputSchema, editRefusalSchema, writeOutputSchema } from '../schema/constants.ts';
import type { EditInput, EditRefusal } from '../schema/constants.ts';
import type { SkillsScope } from '../state/create-skill-versions.ts';
import { readWholeSkill } from '../state/read-whole-skill.ts';
import type { SkillAsker, SkillsParts } from '../types.ts';
import { buildEditedFiles } from './build-edited-files.ts';
import { INCLUDED_PROBLEM } from './constants.ts';
import { describeEdit } from './describe-edit.ts';
import type { EditedText } from './describe-edit.ts';
import { describeSkillRefusal } from './describe-skill-refusal.ts';
import { pickReplaced, pickSkillWrite } from './pick-skill-write.ts';
import type { SkillWriteStep } from './pick-skill-write.ts';
import { readNamed } from './read-named.ts';
import { toChangeImpact } from './to-change-impact.ts';
import { writeSkill } from './write-skill.ts';

type EditStep =
  | Extract<SkillWriteStep, { kind: 'write' }>
  | { readonly kind: 'refused'; readonly refusal: EditRefusal };

export function buildEditSkill(kit: SkillsKit, parts: SkillsParts) {
  const readStep = async (
    tx: ReadTx<SkillsScope>,
    input: EditInput,
    asker: SkillAsker,
  ): Promise<EditStep> => {
    const step = await readEditChoice(tx, parts, input, asker);

    if (step.kind === 'refused') {
      await readNamed(tx, parts, input.name);
    }

    return step;
  };

  return kit.operation({
    toolName: 'skills_edit',
    description:
      'Edits one file of a skill, and returns the new version. Use it to correct or extend a file you read with skills_read. Give changes to replace passages, append to add at the end, or body to replace all the text. To create a skill or replace all its files, use skills_write. Each file can hold up to 1 MiB and the skill up to 10 MiB.',
    input: editInputSchema,
    output: writeOutputSchema,
    refusal: editRefusalSchema,
    effects: ['skills.edit', 'skills.write'],
    describeRefusal: describeSkillRefusal,
    check: async (input, tx) => {
      const hasPart = input.changes !== undefined || input.append !== undefined;

      if ((input.body === undefined) !== hasPart) {
        return invalid([], 'give body alone, or changes, append or both');
      }

      const asker = await parts.readAsker(tx);
      const step = await readStep(tx, input, asker);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: (input, tx) =>
      toChangeImpact(tx, {
        name: input.name,
        named: parts.held.list().filter((skill) => skill.name === input.name),
        undoable: false,
      }),
    describe: async (input, tx) => {
      const edited = await readEditedText(tx, parts, input);

      return describeEdit(input, edited);
    },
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

async function readEditChoice(
  tx: ReadTx<SkillsScope>,
  parts: SkillsParts,
  input: EditInput,
  asker: SkillAsker,
): Promise<EditStep> {
  const isIncluded = parts.held
    .listAll()
    .some((entry) => entry.layer === 'included' && entry.name === input.name);

  if (isIncluded) {
    return refuse({ kind: 'refused', problems: [INCLUDED_PROBLEM] });
  }

  const skills = parts.held.list();
  const skill = pickAskedSkills(skills, asker).find((entry) => entry.name === input.name);

  if (skill === undefined) {
    return refuse({ kind: 'not-listed', skill: input.name });
  }

  if (skill.version !== input.version) {
    return refuse({ kind: 'stale', name: skill.name, version: skill.version });
  }

  const whole = await readWholeSkill(tx, parts.versions, skill);

  const edited = buildEditedFiles(whole, input);

  if (edited.kind === 'refused') {
    return edited;
  }

  // Your edit of the assistant's skill goes over your own of the name, if you have one.
  const named = skills.filter((entry) => entry.name === skill.name);
  const base = pickReplaced(named, asker)?.version ?? null;

  return pickSkillWrite(skills, asker, { name: skill.name, base, files: edited.files });
}

async function readEditedText(
  tx: ReadTx<SkillsScope>,
  parts: SkillsParts,
  input: EditInput,
): Promise<EditedText | null> {
  const skill = pickInForce(parts.held.list()).find((entry) => entry.name === input.name);

  if (skill === undefined) {
    return null;
  }

  const whole = await readWholeSkill(tx, parts.versions, skill);

  const text = input.path === undefined ? whole.body : whole.files.get(normalize(input.path));

  return text === undefined ? null : { text, layer: skill.layer };
}
