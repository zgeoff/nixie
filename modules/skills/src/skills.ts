import type { Impact, ReadTx } from '@heynixie/kernel';
import { defineFeature, done, invalid, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { SKILL_SHORT_ID_PREFIX, SKILL_SUBJECT_TYPE } from './constants.ts';
import { skillsContext } from './context/skills-context.ts';
import { checkWrittenSkill } from './definitions/check-written-skill.ts';
import { skillsGate } from './gate/skills-gate.ts';
import { buildEditedFiles } from './operations/build-edited-files.ts';
import { describeSkillRefusal } from './operations/describe-skill-refusal.ts';
import { pickRetirementStep } from './operations/pick-retirement-step.ts';
import { pickSkillWrite } from './operations/pick-skill-write.ts';
import type { SkillWriteStep } from './operations/pick-skill-write.ts';
import { writeSkillRetirement } from './operations/write-skill-retirement.ts';
import { writeSkill } from './operations/write-skill.ts';
import {
  editInputSchema,
  editRefusalSchema,
  listOutputSchema,
  readInputSchema,
  readOutputSchema,
  retireInputSchema,
  retireOutputSchema,
  retireRefusalSchema,
  writeInputSchema,
  writeOutputSchema,
  writeRefusalSchema,
} from './schema/constants.ts';
import type {
  EditInput,
  EditRefusal,
  ReadInput,
  ReadOutput,
  WriteInput,
} from './schema/constants.ts';
import { buildShownSkill } from './state/build-shown-skill.ts';
import { createHeldSkills } from './state/create-held-skills.ts';
import { createSkillVersions } from './state/create-skill-versions.ts';
import type { SkillVersions, SkillsScope, SkillsTables } from './state/create-skill-versions.ts';
import { pickSkillView } from './state/pick-skill-view.ts';
import type { ListedSkill, Skill, SkillLayer, SkillsOptions } from './types.ts';

const READ_IMPACT = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

type EditStep =
  | Extract<SkillWriteStep, { kind: 'write' }>
  | { readonly kind: 'refused'; readonly refusal: EditRefusal };

interface RetirementWords {
  readonly toolName: string;
  readonly description: string;
}

// The skills of both layers: the owner's, and the assistant's own, which stand in for the owner's
// of the same name. Each operation acts on its caller's layer. Policy decides whether a change of
// the assistant's waits for the owner. The gate and the catalog read the committed state.
export function skills(options: SkillsOptions) {
  const versions = createSkillVersions();
  const held = createHeldSkills(options.assistantActorID);

  const kit = defineFeature<SkillsTables>()({
    name: 'skills',
    subjects: { skill: { shortIDPrefix: SKILL_SHORT_ID_PREFIX, forget: 'plain' } },
    migrations: [...versions.migrations],
  });

  const pickLayer = (actorID: string): SkillLayer =>
    actorID === options.assistantActorID ? 'assistant' : 'owner';

  const listNamed = (name: string) => held.list().filter((skill) => skill.name === name);

  // The write to make, or a refusal. It reads each skill that a refusal names, so a forget of one erases
  // the refusal too.
  const readWriteStep = async (
    tx: ReadTx<SkillsScope>,
    input: WriteInput,
    actorID: string,
  ): Promise<SkillWriteStep> => {
    const step = pickSkillWrite(held.list(), pickLayer(actorID), {
      name: input.name,
      base: input.version ?? null,
      files: Object.fromEntries(input.files.map((entry) => [entry.path, entry.text])),
    });

    if (step.kind === 'refused') {
      await readEach(tx, versions, listNamed(input.name));
    }

    return step;
  };

  const readEditStep = async (
    tx: ReadTx<SkillsScope>,
    input: EditInput,
    actorID: string,
  ): Promise<EditStep> => {
    const step = await readEditChoice(tx, input, actorID);

    if (step.kind === 'refused') {
      await readEach(tx, versions, listNamed(input.name));
    }

    return step;
  };

  const readEditChoice = async (
    tx: ReadTx<SkillsScope>,
    input: EditInput,
    actorID: string,
  ): Promise<EditStep> => {
    const layer = pickLayer(actorID);
    const skill = pickSkillView(held.list(), layer).find((entry) => entry.name === input.name);

    if (skill === undefined) {
      return refuse({ kind: 'not-listed', skill: input.name });
    }

    if (skill.version !== input.version) {
      return refuse({ kind: 'stale', name: skill.name, version: skill.version });
    }

    const whole = await readWholeSkill(tx, versions, skill);

    const edited = buildEditedFiles(whole, input);

    return edited.kind === 'refused'
      ? refuse(edited)
      : pickSkillWrite(held.list(), layer, {
          name: skill.name,
          base: skill.version,
          files: edited.files,
        });
  };

  // Retiring and restoring differ only in which way the skill goes.
  const buildRetirement = (retired: boolean, words: RetirementWords) =>
    kit.operation({
      ...words,
      input: retireInputSchema,
      output: retireOutputSchema,
      refusal: retireRefusalSchema,
      describeRefusal: (refusal) => refusal.reason,
      check: (input, tx) => {
        const step = pickRetirementStep(held.list(), pickLayer(tx.action.actor.id), {
          name: input.name,
          retired,
        });

        return step.kind === 'refused' ? refuse(step) : undefined;
      },
      impact: (input) => toChangeImpact(input.name, listNamed(input.name)),
      describe: (input) => ({
        sentence: `${retired ? 'Retire' : 'Restore'} the skill ${input.name}`,
        fields: [],
      }),
      apply: async (tx, input) => {
        const request = { name: input.name, retired };
        const step = pickRetirementStep(held.list(), pickLayer(tx.action.actor.id), request);

        if (step.kind === 'refused') {
          return refuse(step);
        }

        const output = await writeSkillRetirement(tx, versions, step.skill, request);

        return done(output);
      },
      sources: () => [],
    });

  const operations = {
    'skills.read': kit.operation({
      toolName: 'skills_read',
      description:
        "Reads a skill on your list, and returns its version with its instructions and the names of its other files, or one of those files. Use it before you start work that matches a skill's description, and follow what it says. A skill grants nothing, so each action it describes is an ordinary tool call.",
      input: readInputSchema,
      output: readOutputSchema,
      check: (input) =>
        input.path === undefined || isInsideFolder(input.path)
          ? undefined
          : invalid('path', "write a path inside the skill's folder, such as references/fields.md"),
      impact: () => READ_IMPACT,
      describe: (input) => ({
        sentence: `Read the skill ${input.name}`,
        fields: input.path === undefined ? [] : [{ label: 'File', value: input.path }],
      }),
      apply: async (tx, input) => {
        const view = pickSkillView(held.list(), pickLayer(tx.action.actor.id));

        const output = await readSkill(tx, versions, view, input);

        return done(output);
      },

      // A forget of a skill erases every result whose text came from it, so the instructions and
      // each file name the skill; a miss names nothing.
      sources: (output, reads) =>
        output.kind === 'skill' || output.kind === 'file'
          ? reads.filter((read) => read.type === SKILL_SUBJECT_TYPE)
          : [],
    }),

    'skills.list': kit.operation({
      description: 'Returns the active skills you work on, each with its version and files.',
      input: z.strictObject({}),
      output: listOutputSchema,
      impact: () => READ_IMPACT,
      describe: () => ({ sentence: 'List the skills', fields: [] }),
      apply: (tx) =>
        done({
          skills: pickSkillView(held.list(), pickLayer(tx.action.actor.id)).map((skill) => ({
            name: skill.name,
            layer: skill.layer,
            description: skill.description,
            version: skill.version,
            coveredTools: [...skill.coveredTools],
            files: [...skill.files],
          })),
        }),
      sources: () => [],
    }),

    'skills.write': kit.operation({
      toolName: 'skills_write',
      description:
        'Creates a skill, or replaces one with all its files, and returns its version. Use it to save steps that work for a recurring job. To change one file, use skills_edit. Each file can hold up to 1 MiB and the whole skill up to 10 MiB.',
      input: writeInputSchema,
      output: writeOutputSchema,
      refusal: writeRefusalSchema,
      describeRefusal: describeSkillRefusal,
      check: async (input, tx) => {
        const step = await readWriteStep(tx, input, tx.action.actor.id);

        return step.kind === 'refused' ? step : undefined;
      },
      impact: (input) => toChangeImpact(input.name, listNamed(input.name)),
      describe: (input) => ({
        sentence: `Write the skill ${input.name}`,
        fields: input.files.map((entry) => ({ label: entry.path, value: entry.text })),
      }),
      apply: async (tx, input) => {
        const step = await readWriteStep(tx, input, tx.action.actor.id);

        if (step.kind === 'refused') {
          return step;
        }

        const output = await writeSkill(tx, versions, step);

        return done(output);
      },
      sources: () => [],
    }),

    'skills.edit': kit.operation({
      toolName: 'skills_edit',
      description:
        'Edits one file of a skill, and returns the new version. Use it to correct or extend a file you read with skills_read. To create a skill or replace all its files, use skills_write. Each file can hold up to 1 MiB and the skill up to 10 MiB.',
      input: editInputSchema,
      output: writeOutputSchema,
      refusal: editRefusalSchema,
      describeRefusal: describeSkillRefusal,
      check: async (input, tx) => {
        if ((input.body === undefined) === (input.append === undefined)) {
          return invalid([], 'give body or append, one of them');
        }

        const step = await readEditStep(tx, input, tx.action.actor.id);

        return step.kind === 'refused' ? step : undefined;
      },
      impact: (input) => toChangeImpact(input.name, listNamed(input.name)),
      describe: (input) => ({
        sentence: `Edit ${input.path ?? 'the instructions'} of the skill ${input.name}`,
        fields: [{ label: 'Text', value: input.body ?? input.append ?? '' }],
      }),
      apply: async (tx, input) => {
        const step = await readEditStep(tx, input, tx.action.actor.id);

        if (step.kind === 'refused') {
          return step;
        }

        const output = await writeSkill(tx, versions, step);

        return done(output);
      },
      sources: () => [],
    }),

    'skills.retire': buildRetirement(true, {
      toolName: 'skills_retire',
      description:
        "Retires a skill you wrote. Use it to take a procedure you no longer follow off your skill list without losing its files. To bring it back, use skills_restore. You can't retire a skill from the definitions folder, because you didn't write it.",
    }),

    'skills.restore': buildRetirement(false, {
      toolName: 'skills_restore',
      description:
        'Restores a skill you retired, with its files, to your skill list. Use it when you follow its procedure again. It refuses while another skill on your list has the name.',
    }),
  } as const;

  const feature = kit.feature({
    about: 'write, edit and retire skills.',
    operations,
    projections: [versions.projection],
    inMemory: [held.projection],
  });

  const listAssistantSkills = () => pickSkillView(held.list(), 'assistant');

  // The shown items a tool result gives the model: one for the instructions of a skill, so the gate knows
  // the model holds them, and none for a file or a miss.
  const listShownItems = (operation: string, value: unknown): readonly string[] => {
    const parsed = readOutputSchema.safeParse(value);

    if (operation !== 'skills.read' || parsed.data?.kind !== 'skill') {
      return [];
    }

    const read = parsed.data;

    return listAssistantSkills()
      .filter((skill) => skill.name === read.skill && skill.version === read.version)
      .map((skill) => buildShownSkill(skill));
  };

  return {
    feature,
    listShownItems,
    gate: skillsGate({
      conversationThreadID: options.conversationThreadID,
      list: listAssistantSkills,
      renderOutsideText: options.renderOutsideText,
    }),
    catalog: skillsContext({
      conversationThreadID: options.conversationThreadID,
      list: listAssistantSkills,
    }),
  };
}

async function readEach(
  tx: ReadTx<SkillsScope>,
  versions: SkillVersions,
  listed: readonly ListedSkill[],
): Promise<void> {
  for (const skill of listed) {
    await versions.read(tx, skill.item);
  }
}

async function readWholeSkill(
  tx: ReadTx<SkillsScope>,
  versions: SkillVersions,
  listed: ListedSkill,
): Promise<Skill> {
  const read = await versions.read(tx, listed.item);

  invariant(read.kind === 'found', `the skill ${listed.name} would not read: ${read.kind}`);

  const checked = checkWrittenSkill(read.item.body.name, read.item.body.files);

  invariant(checked.kind === 'checked', `the skill ${listed.name} no longer checks`);

  return checked.skill;
}

const CHANGE_IMPACT = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

// A newer proposal for a skill closes the older one's card. It uses the name, because a change to the
// owner's skill of that name can end a change to the assistant's, and each skill that has the name, so a
// forget of one closes the card.
function toChangeImpact(name: string, named: readonly ListedSkill[]): Impact {
  return {
    ...CHANGE_IMPACT,
    uses: [{ type: SKILL_SUBJECT_TYPE, id: name }, ...named.map((skill) => skill.item)],
    replacesOlder: true,
  };
}

function isInsideFolder(path: string): boolean {
  const parts = path.split('/');

  return (
    !path.includes('\\') && parts.every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

async function readSkill(
  tx: ReadTx<SkillsScope>,
  versions: SkillVersions,
  view: readonly ListedSkill[],
  input: ReadInput,
): Promise<ReadOutput> {
  const listed = view.find((skill) => skill.name === input.name);

  if (listed === undefined) {
    return { kind: 'not-listed', skill: input.name };
  }

  const skill = await readWholeSkill(tx, versions, listed);

  if (input.path === undefined) {
    return {
      kind: 'skill',
      skill: skill.name,
      version: skill.version,
      text: skill.body,
      files: [...listed.files],
    };
  }

  const text = skill.files.get(input.path);

  return text === undefined
    ? { kind: 'no-file', skill: skill.name, path: input.path }
    : { kind: 'file', skill: skill.name, version: skill.version, path: input.path, text };
}
