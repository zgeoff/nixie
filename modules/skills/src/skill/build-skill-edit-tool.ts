import { loadSkillVersions } from '@heynixie/definitions';
import { bodyChangesSchema, defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition, ToolRun } from '@heynixie/tools/definition';
import { relatedMemoryOutput } from '@heynixie/tools/related';
import { z } from 'zod';
import type { SkillToolsContext } from '../types';
import { buildEditedFiles } from './build-edited-files';
import { buildSkillWrite } from './build-skill-write';
import { runSkillWrite } from './run-skill-write';
import { skillNameInput } from './skill-name-input';
import type { SkillWritePlan } from './types';

const skillEditInput = z.strictObject({
  name: skillNameInput,
  version: z.string().min(1).describe('The version of the skill you read with skill.read.'),
  path: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'The file you read, such as references/fields.md or SKILL.md for the whole file including its header. Leave it out to edit just the instructions.',
    ),
  body: z
    .string()
    .exactOptional()
    .describe('The replacement text, such as "Sort by date." Leave it out for changes or append.'),
  changes: bodyChangesSchema,
  append: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'Text to add after any changes, such as a final paragraph. Start it with a newline for a new line. Leave it out to append nothing.',
    ),
});

export function buildSkillEditTool(context: SkillToolsContext): ToolDefinition {
  return defineTool({
    name: 'skill.edit',
    description:
      'Edits one file of a skill and returns the new version. Use it to correct or extend ' +
      'a file you read with skill.read. To create a skill or replace the whole set of files, ' +
      'use skill.write. Give body alone, or changes, append or both. If the skill changed ' +
      'since you read it, nothing is written. Each file can hold up to 1 MiB and the skill ' +
      'up to 10 MiB. related lists memory close to the skill.',
    input: skillEditInput,
    output: z.strictObject({
      status: z.literal('applied'),
      message: z.string(),
      version: z.string(),
      related: relatedMemoryOutput.exactOptional(),
    }),
    declaration: {
      effects: ['write'],
      destinations: [],
      amount: null,
      content: ['body', 'changes', 'append'],
      results: {
        status: 'owner_data',
        message: 'owner_data',
        version: 'owner_data',
        related: 'untrusted',
      },
    },
    execution: 'direct',
    clear: async (input, tool) => {
      const parsed = skillEditInput.safeParse(input);

      if (!parsed.success) {
        return null;
      }

      const plan = await readSkillEdit(context, tool.run, parsed.data);

      return plan.status === 'error' ? plan.message : null;
    },
    run: async (call, tool) => {
      const plan = await readSkillEdit(context, tool.run, call.input);

      return runSkillWrite(context, call, tool, plan);
    },
  });
}

async function readSkillEdit(
  context: SkillToolsContext,
  run: ToolRun,
  input: z.output<typeof skillEditInput>,
): Promise<SkillWritePlan> {
  const inForce = context.readInForce();
  const name = input.name;
  const current = inForce?.skills.find((candidate) => candidate.name === name);

  if (
    inForce === null ||
    current === undefined ||
    !context.readSkillList(run, inForce).includes(name)
  ) {
    return { status: 'error', message: `The skill ${name} is not on your skill list.` };
  }

  if (current.skillHash !== input.version) {
    return {
      status: 'error',
      message: `${name} changed since you read it, so nothing was written. Read it again with skill.read`,
    };
  }

  const versions = await loadSkillVersions(context.log.writer.db, [current.skillHash]);

  const version = versions.get(current.skillHash);

  if (version === undefined) {
    return {
      status: 'error',
      message: `The version of ${name} is unavailable. Read it again with skill.read.`,
    };
  }

  const edited = buildEditedFiles(version.files, input);

  return edited.status === 'error' ? edited : buildSkillWrite(inForce, name, edited.files);
}
