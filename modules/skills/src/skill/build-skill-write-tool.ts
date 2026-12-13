import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { relatedMemoryOutput } from '@heynixie/tools/related';
import { z } from 'zod';
import type { SkillToolsContext } from '../types';
import { buildSkillWrite } from './build-skill-write';
import { runSkillWrite } from './run-skill-write';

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
      'recurs, once you know the steps that work. Before replacing a skill, read it with ' +
      'skill.read. To change just one file, use skill.edit. A ' +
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
    clear: (input) => {
      const parsed = skillWriteInput.safeParse(input);

      if (!parsed.success) {
        return Promise.resolve(null);
      }

      const plan = buildSkillWrite(context.readInForce(), parsed.data.name, parsed.data.files);
      const refusal = plan.status === 'error' ? plan.message : null;

      return Promise.resolve(refusal);
    },
    run: (call, tool) =>
      runSkillWrite(
        context,
        call,
        tool,
        buildSkillWrite(context.readInForce(), call.input.name, call.input.files),
      ),
  });
}
