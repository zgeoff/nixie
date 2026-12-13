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
      'Creates or replaces a skill with all its files and returns applied with a message. ' +
      'If present, related lists memories about the skill. Use it to save steps that work ' +
      'for a recurring job. Read an existing skill with skill.read before replacing it. ' +
      'To change one file, use skill.edit. In the SKILL.md frontmatter, you can list up to ' +
      '64 exact tool names under covered-tools. On the loop harness, if the skill is on ' +
      'your list and you have yet to see its instructions, the first valid call to a covered ' +
      'tool stops before the tool runs. Read the instructions it returns or points you to ' +
      'and decide whether to retry. When you list tools, keep the body within 24,000 UTF-16 ' +
      'code units. Each file can hold up to 1 MiB and the whole skill up to 10 MiB.',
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
