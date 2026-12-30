import type { Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import { readInputSchema, readOutputSchema, readRefusalSchema } from '../schema/constants.ts';
import type { ReadOutput, ReadRefusal } from '../schema/constants.ts';
import { readHeldPrompt } from '../state/read-held-prompt.ts';
import { readPromptVersion } from '../state/read-prompt-version.ts';
import { buildReadOutput } from './build-read-output.ts';
import { READ_IMPACT } from './constants.ts';
import { describePrompt } from './describe-prompt.ts';
import { describeReadRefusal } from './describe-read-refusal.ts';
import { listReadableNames } from './list-readable-names.ts';
import { readPromptTarget } from './read-prompt-target.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

export function buildRead(
  parts: InstructionsParts,
): Operation<InstructionsScope, z.infer<typeof readInputSchema>, ReadOutput, ReadRefusal> {
  return {
    toolName: 'instructions_read',
    description: [
      'Reads a shared prompt or one agent’s persona or instructions and returns its text and version. For a shared prompt, it shows each built-in part, any saved replacement and the values the part can name.',
      'Use it before instructions_edit, or when {{ owner.name }} asks how an agent is told to behave.',
      'A part may name the values listed with it, in double curly braces, and no others.',
    ].join(' '),
    input: readInputSchema.extend({
      prompt: parts.promptField,
      agentID: parts.agentIDField.exactOptional(),
    }),
    output: readOutputSchema,
    refusal: readRefusalSchema,
    describeRefusal: describeReadRefusal,
    impact: () => READ_IMPACT,
    describe: (input) => ({
      sentence: `Read ${describePrompt(input.prompt)}`,
      fields:
        input.version === undefined ? [] : [{ label: 'Version', value: String(input.version) }],
    }),
    apply: async (tx, input) => {
      const names = listReadableNames(parts);

      if (!names.includes(input.prompt)) {
        return refuse({ kind: 'no-prompt', prompts: names });
      }

      const target = await readPromptTarget(tx, parts, input, tx.action);

      if (target === null) {
        return refuse({ kind: 'no-agent' });
      }

      const held = await readHeldPrompt(tx, parts, target.prompt, target.agentID);

      if (input.version === undefined) {
        return done(
          buildReadOutput(parts.registry, {
            prompt: input.prompt,
            version: held?.version ?? null,
            body: held?.body ?? target.fallback,
          }),
        );
      }

      const body = held === null ? null : await readPromptVersion(tx, parts, held, input.version);

      return body === null
        ? refuse({ kind: 'no-version', current: held?.version ?? null })
        : done(
            buildReadOutput(parts.registry, {
              prompt: input.prompt,
              version: input.version,
              body,
            }),
          );
    },
  };
}
