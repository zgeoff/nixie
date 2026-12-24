import type { Impact, ReadTx } from '@heynixie/kernel';
import { defineFeature, done, invalid, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { SKILL_SHORT_ID_PREFIX, SKILL_SUBJECT_TYPE } from './constants.ts';
import { skillsContext } from './context/skills-context.ts';
import { checkWrittenSkill } from './definitions/check-written-skill.ts';
import { skillsGate } from './gate/skills-gate.ts';
import { buildEditedFiles } from './operations/build-edited-files.ts';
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

// The skills of both layers: the owner's, and the assistant's own, which stand in for the owner's
// of the same name. Each operation acts on its caller's layer. Policy decides whether a change of
// the assistant's waits for the owner. The gate and the catalog read the committed state.
export function skills(options: SkillsOptions) {
  const versions = createSkillVersions();
  const held = createHeldSkills(options.assistantActorID);

  const kit = defineFeature<SkillsTables>()({
    name: 'skills',
    subjects: { skill: { shortIDPrefix: SKILL_SHORT_ID_PREFIX } },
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

  const operations = {
    'skills.read': kit.operation({
      toolName: 'skills_read',
      description:
        'Reads a skill on your list and returns its current version and either its instructions and list of other files or one of those files. Use it when the work in front of you matches the description of a skill on your list, before you start, and follow what it says. A skill grants nothing, so each action it describes is an ordinary tool call.',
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
        'Creates or replaces a skill with all its files and returns applied with its version. Use it to save steps that work for a recurring job. To replace a skill, read it with skills_read and give its version; if the skill changed since, nothing is written and stale names the current version. To change one file, use skills_edit. In the SKILL.md frontmatter, you can list up to 64 exact tool names under covered-tools. If you haven’t read the skill yet, your first valid call to one of those tools may show you the skill instead of running the tool. Read it before deciding whether to retry. For a skill that lists tools, limit the body to 24,000 characters. Each file can hold up to 1 MiB and the whole skill up to 10 MiB.',
      input: writeInputSchema,
      output: writeOutputSchema,
      refusal: writeRefusalSchema,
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
        'Edits one file of a skill and returns the new version. Use it to correct or extend a file you read with skills_read. To create a skill or replace the whole set of files, use skills_write. Give body or append. If the skill changed since you read it, nothing is written and stale names the current version. Each file can hold up to 1 MiB and the skill up to 10 MiB.',
      input: editInputSchema,
      output: writeOutputSchema,
      refusal: editRefusalSchema,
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

    'skills.retire': kit.operation({
      toolName: 'skills_retire',
      description:
        'Retires a skill you wrote or restores one you retired, and returns its name and whether it is retired. Use it to take an obsolete procedure off your skill list without losing its files. You cannot retire a skill from the definitions folder.',
      input: retireInputSchema,
      output: retireOutputSchema,
      refusal: retireRefusalSchema,
      check: (input, tx) => {
        const step = pickRetirementStep(held.list(), pickLayer(tx.action.actor.id), {
          name: input.name,
          retired: input.retired ?? true,
        });

        return step.kind === 'refused' ? refuse(step) : undefined;
      },
      impact: (input) => toChangeImpact(input.name, listNamed(input.name)),
      describe: (input) => ({
        sentence:
          input.retired === false
            ? `Restore the skill ${input.name}`
            : `Retire the skill ${input.name}`,
        fields: [],
      }),
      apply: async (tx, input) => {
        const request = { name: input.name, retired: input.retired ?? true };
        const step = pickRetirementStep(held.list(), pickLayer(tx.action.actor.id), request);

        if (step.kind === 'refused') {
          return refuse(step);
        }

        const output = await writeSkillRetirement(tx, versions, step.skill, request);

        return done(output);
      },
      sources: () => [],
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
