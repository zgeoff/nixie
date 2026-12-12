import { createShortID } from '@heynixie/db/database';
import type { ParseProblem, ParsedSkill } from '@heynixie/definitions';
import { checkSkillFiles } from '@heynixie/definitions';
import { defineTool } from '@heynixie/tools/definition';
import type {
  ToolCall,
  ToolContext,
  ToolDefinition,
  ToolOutcome,
} from '@heynixie/tools/definition';
import { addRelatedMemory, relatedMemoryOutput } from '@heynixie/tools/related';
import { z } from 'zod';
import type { SkillToolsContext } from '../types';
import { writeAppliedSkill } from './write-applied-skill';

const filesSchema = z
  .array(
    z.strictObject({
      path: z
        .string()
        .describe(
          "The file's path inside the skill's folder, such as SKILL.md or " +
            'references/fields.md.',
        ),
      text: z.string().describe("The file's whole text."),
    }),
  )
  .min(1)
  .describe(
    'Every file of the skill, because the set replaces the whole skill. SKILL.md ' +
      'opens with YAML frontmatter between --- lines that holds the name and a ' +
      'description, up to 1,024 characters, of when to use the skill.',
  );

const skillWriteInput = z.strictObject({
  name: z
    .string()
    .describe(
      "The skill's name, which its folder takes, in lowercase words joined by hyphens, " +
        'up to 64 characters, such as invoice-format.',
    ),
  files: filesSchema,
});

export function buildSkillWriteTool(context: SkillToolsContext): ToolDefinition {
  return defineTool({
    name: 'skill.write',
    description:
      'Writes a new skill, or a new version of one, with its complete set of files, and ' +
      'returns applied with a message. Use it to keep a procedure for a job that ' +
      'recurs, once you know the steps that work. Read the version in force with skill.read ' +
      'first. It is in force for new tasks once it returns, so call skill.reload to use it here. A ' +
      'file holds text of up to 1 MiB, and the skill up to 10 MiB. related lists memory close ' +
      'to the skill.',
    input: skillWriteInput,
    output: z.strictObject({
      status: z.literal('applied'),
      message: z.string(),
      related: relatedMemoryOutput.exactOptional(),
    }),
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        status: 'owner_data',
        message: 'owner_data',
        related: 'untrusted',
      },
    },
    execution: 'direct',
    run: async (call, tool) => {
      const outcome = await runSkillWrite(context, call, tool);

      if (outcome.status !== 'ok') {
        return outcome;
      }

      const input = call.input;

      return addRelatedMemory(outcome, context.relatedMemory, {
        callID: call.callID,
        text: [input.name, ...input.files.map((file) => file.text)].join('\n'),
      });
    },
  });
}

async function runSkillWrite(
  context: SkillToolsContext,
  call: ToolCall<z.output<typeof skillWriteInput>>,
  tool: ToolContext,
): Promise<ToolOutcome> {
  const run = tool.run;
  const input = call.input;
  const name = input.name;
  const files = input.files;
  const inForce = context.readInForce();

  if (inForce === null) {
    return { status: 'error', message: 'no definitions are in force yet' };
  }

  const checked = checkSkillFiles(name, files);

  if (isProblemList(checked)) {
    const problems = checked.map((problem) => `${problem.path}: ${problem.reason}`);

    return { status: 'error', message: `the skill fails the seed checks: ${problems.join('; ')}` };
  }

  const skill = checked;
  const base = inForce.skills.find((candidate) => candidate.name === name) ?? null;

  if (base?.skillHash === skill.skillHash) {
    return { status: 'error', message: `the files match the version of ${name} in force` };
  }

  const definitions = {
    snapshotHash: inForce.snapshotHash,
    personaVersion: inForce.personaVersion,
  };

  const provenance = { runID: run.runID, callID: call.callID, profile: run.model.profile };
  const baseHash = base?.skillHash ?? null;

  const isApplied = await writeAppliedSkill(context.log, {
    writeID: createShortID(),
    skill,
    baseHash,
    rule: tool.allowedBy ?? null,
    thread: run.thread,
    definitions,
    provenance,
    at: context.clock.now(),
    ...(run.requireUncut === undefined ? {} : { requireUncut: run.requireUncut }),
  });

  if (!isApplied) {
    return {
      status: 'error',
      message: `${name} changed since you read it, so nothing was written. Read it again with skill.read`,
    };
  }

  await context.runInForceSeed();

  return {
    status: 'ok',
    result: {
      status: 'applied',
      message:
        `applied ${name}; it is in force for new tasks. Call skill.reload with ${name} to use it ` +
        'in this conversation.',
    },
  };
}

function isProblemList(
  checked: ParsedSkill | readonly ParseProblem[],
): checked is readonly ParseProblem[] {
  return Array.isArray(checked);
}
